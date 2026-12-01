/* Visor de canales pluviales · Cartagena de Indias
   Mapa (Leaflet) + datos en Firebase Realtime Database.

   Estructura en la base de datos (sin cambios respecto a versiones anteriores):
     /canales/{id}      objeto canal
     /boxculverts/{id}  objeto box culvert (mismo esquema)
*/

'use strict';

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getDatabase, ref, set, get, remove } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

/* ── Firebase ─────────────────────────────────────────────── */
const firebaseConfig = {
  apiKey:            'AIzaSyAZWt1Lt0zw7NOPiBGeBtaAKD3XM_F1-1k',
  authDomain:        'canalesfluviales.firebaseapp.com',
  databaseURL:       'https://canalesfluviales-default-rtdb.firebaseio.com',
  projectId:         'canalesfluviales',
  storageBucket:     'canalesfluviales.firebasestorage.app',
  messagingSenderId: '778776793484',
  appId:             '1:778776793484:web:ebdf4a3b42c446f26dc6a9'
};

const db = getDatabase(initializeApp(firebaseConfig));
const fbSet    = (path, value) => set(ref(db, path), value);
const fbGet    = (path) => get(ref(db, path)).then(s => s.val());
const fbRemove = (path) => remove(ref(db, path));

/* ── Constantes ───────────────────────────────────────────── */
const LOCALIDAD_NAMES = {
  1: 'Histórica y del Caribe Norte',
  2: 'De la Virgen y Turística',
  3: 'Industrial de la Bahía'
};

const ADMIN_CREDENTIALS = { user: 'Admin', pass: 'Valo2026' };

const ESTADOS = [
  { key: 'Bueno',      cls: 'estado-bueno',      color: '#2e7d4f' },
  { key: 'Regular',    cls: 'estado-regular',    color: '#c99419' },
  { key: 'Deficiente', cls: 'estado-deficiente', color: '#d9661f' },
  { key: 'Crítico',    cls: 'estado-critico',    color: '#b42318' }
];
const DEFAULT_COLOR = '#1859a8';

const TYPE = {
  canal:      { label: 'Canal',       path: 'canales' },
  boxculvert: { label: 'Box culvert', path: 'boxculverts' }
};

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const BASEMAPS = {
  gris: () => L.layerGroup([
    L.tileLayer(`${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
      attribution: 'Mapa base &copy; Esri, HERE, Garmin, &copy; OpenStreetMap', maxNativeZoom: 16, maxZoom: 19
    }),
    L.tileLayer(`${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
      maxNativeZoom: 16, maxZoom: 19
    })
  ]),
  oscuro: () => L.layerGroup([
    L.tileLayer(`${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
      attribution: 'Mapa base &copy; Esri, HERE, Garmin, &copy; OpenStreetMap', maxNativeZoom: 16, maxZoom: 19
    }),
    L.tileLayer(`${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
      maxNativeZoom: 16, maxZoom: 19
    })
  ]),
  calles: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19
  }),
  satelite: () => L.layerGroup([
    L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
      attribution: 'Imágenes &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 19
    }),
    L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, opacity: 0.8 }),
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19 })
  ]),
  topo: () => L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    maxZoom: 17
  })
};

/* ── Estado ───────────────────────────────────────────────── */
let canales = [];
let boxculverts = [];
let filteredCanales = [];
let filteredBoxculverts = [];

let map, linesLayer, flowLayer, arrowLayer, selLayer, canalLayer, bcLayer, baseLayer = null;
let currentBase = 'gris';
const DARK_BASES = ['oscuro', 'satelite'];
const ARROW_MIN_ZOOM = 15;
const markerIndex = new Map();          // "tipo:id" → marker

let active = null;                      // { type, entity }
let editing = { id: null, type: 'canal' };
let isAdmin = false;

const filters = { localidad: '', estado: '', query: '' };
const visible = { puntos: true, lineas: true, boxculverts: true, flujo: true };

let pickType = null;                    // tipo que se está ubicando en el mapa
const draw = { on: false, canal: null, points: [], line: null, vertices: [] };

const $ = (id) => document.getElementById(id);

const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } }
};

/* ── Utilidades ───────────────────────────────────────────── */
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeUrl(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

function normalize(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const estadoInfo = (estado) => ESTADOS.find(e => e.key === estado) || null;
const getEstadoColor = (estado) => estadoInfo(estado)?.color || DEFAULT_COLOR;
const entityColor = (e) => e.color || getEstadoColor(e.estado);
const hasTrazado = (c) => Array.isArray(c.trazado) && c.trazado.length >= 2;

function toInt(v) {
  return Number.isFinite(v) ? v : (parseInt(v, 10) || 0);
}

/** Convierte textos como "535 m", "1.250 m", "1,2 km" a metros. */
function parseLongitudM(text) {
  if (!text) return NaN;
  const t = String(text).toLowerCase();
  const m = t.match(/\d[\d.,]*/);
  if (!m) return NaN;
  let n = m[0];
  const km = /km/.test(t);
  if (!km && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
  else n = n.replace(',', '.');
  const v = parseFloat(n);
  return km ? v * 1000 : v;
}

function hora() {
  return new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
}

function formatFecha(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

const isNarrow = () => window.matchMedia('(max-width: 860px)').matches;

/* ── Avisos y estado de sincronización ───────────────────── */
let toastTimer = null;
function showToast(msg, type = 'info') {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function setSync(state, text) {
  const el = $('sync-status');
  el.className = `sync is-${state}`;
  el.textContent = text;
}

/* ── Persistencia ─────────────────────────────────────────── */
function cleanForDB(c) {
  return {
    id:              c.id,
    nombre:          c.nombre          || '',
    cuenca:          c.cuenca          || '—',
    localidad:       c.localidad       || 1,
    localidadNombre: c.localidadNombre || '',
    barrio:          c.barrio          || '—',
    longitud:        c.longitud        || '—',
    inicio:          c.inicio          || '—',
    final:           c.final           || '—',
    seccion:         c.seccion         || '—',
    revestimiento:   c.revestimiento   || '—',
    disenios:        c.disenios        || 'No',
    estado:          c.estado          || 'Regular',
    riesgo:          c.riesgo          || '—',
    etapa:           c.etapa           || 'Diagnóstico',
    beneficiarios:   toInt(c.beneficiarios),
    lat:             c.lat,
    lng:             c.lng,
    color:           c.color           || null,
    trazado:         c.trazado         || null,
    videos:          Array.isArray(c.videos) ? c.videos.filter(v => v && v.trim()) : [],
    plano:           c.plano           || null,
    ficha:           c.ficha           || null,
    informe:         c.informe         || null,
    fotos:           Array.isArray(c.fotos) ? c.fotos.filter(f => f && f.trim()) : [],
    comentarios:     Array.isArray(c.comentarios) ? c.comentarios : []
  };
}

function normalizeEntity(c) {
  return {
    ...c,
    lat:           parseFloat(c.lat),
    lng:           parseFloat(c.lng),
    videos:        Array.isArray(c.videos) ? c.videos : [],
    fotos:         Array.isArray(c.fotos) ? c.fotos : [],
    comentarios:   Array.isArray(c.comentarios) ? c.comentarios : [],
    etapa:         c.etapa || 'Diagnóstico',
    beneficiarios: toInt(c.beneficiarios)
  };
}

async function loadCollection(path) {
  const data = await fbGet(path);
  if (!data) return [];
  return Object.values(data)
    .filter(Boolean)
    .map(normalizeEntity)
    .filter(e => Number.isFinite(e.lat) && Number.isFinite(e.lng));
}

async function saveEntity(type, entity) {
  setSync('busy', 'Guardando…');
  try {
    await fbSet(`${TYPE[type].path}/${entity.id}`, cleanForDB(entity));
    setSync('ok', `Guardado ${hora()}`);
    return true;
  } catch (e) {
    console.error('Error al guardar en Firebase:', e);
    setSync('error', 'Error al guardar');
    showToast('No se pudo guardar. Revise la conexión e intente de nuevo.', 'error');
    return false;
  }
}

async function removeEntity(type, id) {
  setSync('busy', 'Eliminando…');
  try {
    await fbRemove(`${TYPE[type].path}/${id}`);
    setSync('ok', `Guardado ${hora()}`);
    return true;
  } catch (e) {
    console.error('Error al eliminar en Firebase:', e);
    setSync('error', 'Error al eliminar');
    showToast('No se pudo eliminar. Revise la conexión.', 'error');
    return false;
  }
}

const collection = (type) => (type === 'boxculvert' ? boxculverts : canales);

/* ── Inicio ───────────────────────────────────────────────── */
async function initApp() {
  initMap();
  initSide();
  initFilters();
  initSearch();
  initPanel();
  initCRUD();
  initDrawTools();
  initAdmin();
  initComentarios();
  initLightbox();
  initShortcuts();

  $('loader-text').textContent = 'Conectando con la base de datos…';
  try {
    const [c, b] = await Promise.all([loadCollection('canales'), loadCollection('boxculverts')]);
    canales = c;
    boxculverts = b;
    setSync('ok', `Datos cargados ${hora()}`);
  } catch (e) {
    console.error('Error cargando datos:', e);
    setSync('error', 'Sin conexión con la base de datos');
    showToast('No se pudieron cargar los datos. Recargue la página.', 'error');
  }

  applyFilters();
  applyAdminState();
  document.body.classList.remove('is-loading');
  setTimeout(() => map.invalidateSize(), 50);
}

/* ── Mapa ─────────────────────────────────────────────────── */
function initMap() {
  map = L.map('map', {
    center: [10.3910, -75.4794],
    zoom: 13,
    minZoom: 10,
    maxZoom: 19,
    zoomControl: false
  });

  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 140 }).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

  // El orden de creación define qué se dibuja encima.
  selLayer   = L.layerGroup().addTo(map);
  linesLayer = L.layerGroup().addTo(map);
  flowLayer  = L.layerGroup().addTo(map);
  arrowLayer = L.layerGroup();
  canalLayer = L.layerGroup().addTo(map);
  bcLayer    = L.layerGroup().addTo(map);

  setBasemap(store.get('basemap', 'gris'));
  map.on('zoomend', applyLayerVisibility);

  map.on('click', (e) => {
    if (draw.on)  { addDrawPoint(e.latlng); return; }
    if (pickType) { finishPickPoint(e.latlng); return; }
    clearSelection();
  });

  map.on('dblclick', (e) => {
    if (draw.on) { L.DomEvent.stop(e); finishDraw(); }
  });

  const coords = $('cursor-coords');
  map.on('mousemove', (e) => { coords.textContent = `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`; });
  map.on('mouseout', () => { coords.textContent = ''; });
}

function setBasemap(key) {
  if (!BASEMAPS[key]) key = 'gris';
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = BASEMAPS[key]().addTo(map);
  if (baseLayer.bringToBack) baseLayer.bringToBack();
  document.querySelectorAll('#basemaps button').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.base === key));
  });
  store.set('basemap', key);
  const changedTone = DARK_BASES.includes(key) !== DARK_BASES.includes(currentBase);
  currentBase = key;
  document.body.classList.toggle('base-dark', DARK_BASES.includes(key));
  if (changedTone) render();   // el borde de los trazos cambia según el fondo
}

const isDarkBase = () => DARK_BASES.includes(currentBase);

/* ── Render ───────────────────────────────────────────────── */
function render() {
  linesLayer.clearLayers();
  flowLayer.clearLayers();
  arrowLayer.clearLayers();
  canalLayer.clearLayers();
  bcLayer.clearLayers();
  markerIndex.clear();

  filteredCanales.forEach(c => {
    if (hasTrazado(c)) drawCanalLine(c);
    const m = createMarker('canal', c);
    m.addTo(canalLayer);
    markerIndex.set(`canal:${c.id}`, m);
  });

  filteredBoxculverts.forEach(b => {
    const m = createMarker('boxculvert', b);
    m.addTo(bcLayer);
    markerIndex.set(`boxculvert:${b.id}`, m);
  });

  applyLayerVisibility();
  updateCounts();
  renderLegend();
  updateSelectionLayer();
}

function tooltipHtml(type, e) {
  return `<strong>${escapeHtml(e.nombre)}</strong><span>${TYPE[type].label} ${escapeHtml(e.id)} · ${escapeHtml(e.estado || '—')}</span>`;
}

function lineTooltipHtml(c) {
  const ini = c.inicio && c.inicio !== '—' ? c.inicio : 'Inicio';
  const fin = c.final && c.final !== '—' ? c.final : 'Descarga';
  return `${tooltipHtml('canal', c)}<span class="map-tip__flow">${escapeHtml(ini)} <b>→</b> ${escapeHtml(fin)}</span>`;
}

/** Puntos a lo largo de la línea a fracciones dadas de su longitud, con el ángulo del tramo. */
function pointsAlong(latlngs, fractions) {
  const pts = latlngs.map(p => map.project(L.latLng(p), 18));
  const seg = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = pts[i].distanceTo(pts[i - 1]); seg.push(d); total += d; }
  if (!total) return [];
  return fractions.map(f => {
    let target = total * f, i = 0;
    while (i < seg.length - 1 && target > seg[i]) { target -= seg[i]; i++; }
    const a = pts[i], b = pts[i + 1], k = seg[i] ? target / seg[i] : 0;
    const p = L.point(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    return { latlng: map.unproject(p, 18), angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
  });
}

function drawCanalLine(canal) {
  const color = entityColor(canal);
  const dark = isDarkBase();
  const casing = L.polyline(canal.trazado, {
    color: dark ? '#0b1522' : '#ffffff', weight: 9, opacity: dark ? 0.75 : 0.95,
    lineCap: 'round', lineJoin: 'round', interactive: false
  });
  const line = L.polyline(canal.trazado, {
    color, weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round'
  });

  // Pulsos que avanzan del primer vértice (inicio) al último (descarga).
  L.polyline(canal.trazado, {
    color: dark ? '#e9f3ff' : '#ffffff', weight: 3, opacity: 1, dashArray: '1 13',
    lineCap: 'round', interactive: false, className: 'flow-line'
  }).addTo(flowLayer);

  // Flechas de dirección (visibles al acercarse)
  const meters = canal.trazado.reduce((s, p, i, a) => i ? s + L.latLng(a[i - 1]).distanceTo(L.latLng(p)) : 0, 0);
  const n = Math.max(1, Math.min(6, Math.floor(meters / 220)));
  pointsAlong(canal.trazado, Array.from({ length: n }, (_, i) => (i + 0.5) / n)).forEach(({ latlng, angle }) => {
    L.marker(latlng, {
      interactive: false, keyboard: false,
      icon: L.divIcon({
        className: '',
        html: `<div class="flow-arrow" style="--c:${escapeHtml(color)};transform:rotate(${angle.toFixed(1)}deg)"><svg viewBox="0 0 12 12"><path d="M3 2l6 4-6 4"/></svg></div>`,
        iconSize: [16, 16], iconAnchor: [8, 8]
      })
    }).addTo(arrowLayer);
  });

  line.bindTooltip(lineTooltipHtml(canal), { className: 'map-tip', direction: 'top', sticky: true });
  line.on('mouseover', () => line.setStyle({ weight: 7 }));
  line.on('mouseout',  () => line.setStyle({ weight: 5 }));
  line.on('click', (e) => {
    L.DomEvent.stop(e);
    if (draw.on || pickType) return;
    selectEntity('canal', canal, false);
  });

  casing.addTo(linesLayer);
  line.addTo(linesLayer);
}

function createMarker(type, entity) {
  const cls = type === 'boxculvert' ? 'bc-marker' : 'canal-marker';
  const isActive = active && active.type === type && active.entity.id === entity.id;
  const icon = L.divIcon({
    className: '',
    html: `<div class="${cls}${isActive ? ' active' : ''}" style="--c:${escapeHtml(entityColor(entity))}"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });

  const marker = L.marker([entity.lat, entity.lng], {
    icon,
    draggable: isAdmin,
    keyboard: true,
    title: entity.nombre,
    riseOnHover: true,
    zIndexOffset: type === 'boxculvert' ? 100 : 0
  });

  marker.bindTooltip(tooltipHtml(type, entity), { className: 'map-tip', direction: 'top', offset: [0, -8] });

  marker.on('click', (e) => {
    L.DomEvent.stop(e);
    if (draw.on || pickType) return;
    selectEntity(type, entity);
  });

  marker.on('dragend', async (e) => {
    const p = e.target.getLatLng();
    const prev = [entity.lat, entity.lng];
    entity.lat = parseFloat(p.lat.toFixed(6));
    entity.lng = parseFloat(p.lng.toFixed(6));
    if (await saveEntity(type, entity)) {
      showToast(`Nueva ubicación guardada: ${entity.nombre}`, 'success');
      if (active && active.type === type && active.entity.id === entity.id) fillLocation(entity);
    } else {
      [entity.lat, entity.lng] = prev;
      e.target.setLatLng(prev);
    }
  });

  return marker;
}

function refreshActiveMarker() {
  document.querySelectorAll('.canal-marker.active, .bc-marker.active').forEach(el => el.classList.remove('active'));
  if (!active) return;
  markerIndex.get(`${active.type}:${active.entity.id}`)?.getElement()?.firstElementChild?.classList.add('active');
}

/* ── Capas ────────────────────────────────────────────────── */
function applyLayerVisibility() {
  const lineAdded = visible.lineas && !map.hasLayer(linesLayer);
  const showFlow = visible.lineas && visible.flujo;
  const showArrows = showFlow && map.getZoom() >= ARROW_MIN_ZOOM;
  [[visible.puntos, canalLayer], [visible.lineas, linesLayer], [visible.boxculverts, bcLayer], [showArrows, arrowLayer]].forEach(([on, layer]) => {
    if (on && !map.hasLayer(layer)) map.addLayer(layer);
    if (!on && map.hasLayer(layer)) map.removeLayer(layer);
  });
  // Los pulsos deben quedar encima de los trazos: si los trazos se volvieron a agregar, se reubican.
  if (map.hasLayer(flowLayer) && (lineAdded || !showFlow)) map.removeLayer(flowLayer);
  if (showFlow && !map.hasLayer(flowLayer)) map.addLayer(flowLayer);

  $('toggle-puntos').setAttribute('aria-pressed', String(visible.puntos));
  $('toggle-lineas').setAttribute('aria-pressed', String(visible.lineas));
  $('toggle-boxculverts').setAttribute('aria-pressed', String(visible.boxculverts));
  $('toggle-flujo').setAttribute('aria-pressed', String(visible.flujo));
  $('toggle-flujo').disabled = !visible.lineas;
  const anyOn = visible.puntos || visible.lineas || visible.boxculverts;
  $('toggle-all').textContent = anyOn ? 'Ocultar todo' : 'Mostrar todo';
  refreshActiveMarker();
  updateSelectionLayer();
}

function initSide() {
  const bind = (id, key, label) => {
    $(id).addEventListener('click', () => {
      visible[key] = !visible[key];
      applyLayerVisibility();
      showToast(`${label}: ${visible[key] ? 'visibles' : 'ocultos'}`);
    });
  };
  bind('toggle-puntos', 'puntos', 'Puntos de canales');
  bind('toggle-lineas', 'lineas', 'Trazados');
  bind('toggle-boxculverts', 'boxculverts', 'Box culverts');
  $('toggle-flujo').addEventListener('click', () => {
    visible.flujo = !visible.flujo;
    applyLayerVisibility();
    showToast(`Sentido de la corriente: ${visible.flujo ? 'visible' : 'oculto'}`);
  });

  $('toggle-all').addEventListener('click', () => {
    const anyOn = visible.puntos || visible.lineas || visible.boxculverts;
    visible.puntos = visible.lineas = visible.boxculverts = !anyOn;
    applyLayerVisibility();
  });

  document.querySelectorAll('#basemaps button').forEach(b => {
    b.addEventListener('click', () => setBasemap(b.dataset.base));
  });

  const side = $('side');
  const toggle = $('side-toggle');
  const setCollapsed = (c) => {
    side.classList.toggle('is-collapsed', c);
    toggle.setAttribute('aria-expanded', String(!c));
  };
  setCollapsed(store.get('side-collapsed', isNarrow()));
  toggle.addEventListener('click', () => {
    const c = !side.classList.contains('is-collapsed');
    setCollapsed(c);
    store.set('side-collapsed', c);
  });
}

function updateCounts() {
  $('count-canales').textContent  = filteredCanales.length;
  $('count-trazados').textContent = filteredCanales.filter(hasTrazado).length;
  $('count-bc').textContent       = filteredBoxculverts.length;

  $('stat-total').textContent  = canales.length.toLocaleString('es-CO');
  $('stat-bc').textContent     = boxculverts.length.toLocaleString('es-CO');
  $('stat-lineas').textContent = canales.filter(hasTrazado).length.toLocaleString('es-CO');

  const totalM = canales.reduce((sum, c) => {
    const m = parseLongitudM(c.longitud);
    return Number.isFinite(m) ? sum + m : sum;
  }, 0);
  $('stat-km').textContent = `${(totalM / 1000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

  const all = [...canales, ...boxculverts];
  $('stat-ben').textContent  = all.reduce((s, e) => s + toInt(e.beneficiarios), 0).toLocaleString('es-CO');
  $('stat-crit').textContent = all.filter(e => e.estado === 'Crítico').length.toLocaleString('es-CO');
}

function renderLegend() {
  const list = $('legend');
  // Conteo con todos los filtros excepto el de estado, para que el número sirva al filtrar.
  const pool = [...canales.filter(matchesBase), ...boxculverts.filter(matchesBase)];
  const total = pool.length || 1;
  $('statebar').innerHTML = ESTADOS.map(e => {
    const n = pool.filter(x => x.estado === e.key).length;
    return n ? `<span style="flex:${n};background:${e.color}" title="${e.key}: ${n} (${Math.round(n * 100 / total)} %)"></span>` : '';
  }).join('');
  list.innerHTML = ESTADOS.map(e => {
    const n = pool.filter(x => x.estado === e.key).length;
    const cls = filters.estado === e.key ? ' is-active' : (filters.estado ? ' is-dim' : '');
    return `<li><button type="button" class="legend__item${cls}" data-estado="${e.key}" aria-pressed="${filters.estado === e.key}">
      <span class="legend__swatch" style="background:${e.color}"></span>
      <span>${e.key}</span>
      <span class="legend__count">${n}<small>${Math.round(n * 100 / total)} %</small></span>
    </button></li>`;
  }).join('');
  list.querySelectorAll('.legend__item').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.estado;
      $('filter-estado').value = filters.estado === v ? '' : v;
      applyFilters();
    });
  });
}

/* ── Filtros y búsqueda ───────────────────────────────────── */
function matchesQuery(e) {
  if (!filters.query) return true;
  const q = normalize(filters.query);
  return [e.nombre, e.barrio, e.cuenca, e.id].some(v => normalize(v).includes(q));
}

function matchesBase(e) {
  const okL = !filters.localidad || Number(e.localidad) === Number(filters.localidad);
  return okL && matchesQuery(e);
}

function applyFilters() {
  filters.localidad = $('filter-localidad').value;
  filters.estado    = $('filter-estado').value;
  $('filter-localidad').classList.toggle('is-set', !!filters.localidad);
  $('filter-estado').classList.toggle('is-set', !!filters.estado);

  const ok = (e) => matchesBase(e) && (!filters.estado || e.estado === filters.estado);
  filteredCanales     = canales.filter(ok);
  filteredBoxculverts = boxculverts.filter(ok);

  if (active) {
    const list = active.type === 'boxculvert' ? filteredBoxculverts : filteredCanales;
    if (!list.includes(active.entity)) clearSelection();
  }

  render();
}

function initFilters() {
  $('filter-localidad').addEventListener('change', applyFilters);
  $('filter-estado').addEventListener('change', applyFilters);
  $('btn-reset').addEventListener('click', () => {
    $('filter-localidad').value = '';
    $('filter-estado').value = '';
    $('canal-search').value = '';
    filters.query = '';
    $('search-clear').hidden = true;
    renderSearchResults();
    applyFilters();
  });
}

let resultCursor = -1;

function initSearch() {
  const input = $('canal-search');
  const clear = $('search-clear');
  const box = $('search-box');

  let t = null;
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(t);
    t = setTimeout(() => {
      filters.query = input.value.trim();
      applyFilters();
      renderSearchResults();
    }, 120);
  });

  input.addEventListener('focus', () => { if (filters.query) renderSearchResults(); });

  input.addEventListener('keydown', (e) => {
    const items = [...document.querySelectorAll('#search-results .result')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      resultCursor = (resultCursor + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((it, i) => it.classList.toggle('is-active', i === resultCursor));
      items[resultCursor].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const target = items[resultCursor] || items[0];
      if (target) { e.preventDefault(); target.click(); }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (input.value) clear.click(); else input.blur();
    }
  });

  clear.addEventListener('click', () => {
    input.value = '';
    filters.query = '';
    clear.hidden = true;
    applyFilters();
    renderSearchResults();
    input.focus();
  });

  document.addEventListener('click', (e) => {
    if (!box.contains(e.target)) $('search-results').classList.remove('open');
  });
}

function renderSearchResults() {
  const box = $('search-results');
  resultCursor = -1;
  if (!filters.query) { box.classList.remove('open'); box.innerHTML = ''; return; }

  const results = [
    ...filteredCanales.map(e => ({ type: 'canal', e })),
    ...filteredBoxculverts.map(e => ({ type: 'boxculvert', e }))
  ].sort((a, b) => String(a.e.nombre).localeCompare(String(b.e.nombre), 'es'));

  if (!results.length) {
    box.innerHTML = `<div class="results__empty">Sin resultados para «${escapeHtml(filters.query)}» con los filtros actuales.</div>`;
    box.classList.add('open');
    return;
  }

  const MAX = 8;
  const shown = results.slice(0, MAX);
  box.innerHTML = shown.map(({ type, e }, i) => `
    <button type="button" class="result" role="option" data-i="${i}">
      <span class="sym ${type === 'boxculvert' ? 'sym--box' : 'sym--point'}" style="background:${escapeHtml(entityColor(e))}"></span>
      <span><span class="result__name">${escapeHtml(e.nombre)}</span><span class="result__meta">${escapeHtml(e.barrio || '—')} · Cuenca ${escapeHtml(e.cuenca || '—')}</span></span>
      <span class="result__type">${TYPE[type].label}</span>
    </button>`).join('') +
    (results.length > MAX ? `<div class="results__more">${results.length - MAX} resultado(s) más visibles en el mapa</div>` : '');
  box.classList.add('open');

  box.querySelectorAll('.result').forEach(btn => {
    btn.addEventListener('click', () => {
      const { type, e } = shown[Number(btn.dataset.i)];
      map.setView([e.lat, e.lng], Math.max(map.getZoom(), 16), { animate: false });
      selectEntity(type, e);
      box.classList.remove('open');
    });
  });
}

/* ── Selección y ficha ────────────────────────────────────── */
/** Resalta el trazo seleccionado y marca su inicio y su descarga. */
function updateSelectionLayer() {
  selLayer.clearLayers();
  if (!active || active.type !== 'canal' || !hasTrazado(active.entity) || !visible.lineas) return;
  const c = active.entity;
  L.polyline(c.trazado, {
    color: isDarkBase() ? '#ffffff' : '#13263d', weight: 14, opacity: isDarkBase() ? 0.28 : 0.22,
    lineCap: 'round', lineJoin: 'round', interactive: false
  }).addTo(selLayer);

  const ends = [
    { p: c.trazado[0], cls: 'start', label: 'Inicio', txt: c.inicio },
    { p: c.trazado[c.trazado.length - 1], cls: 'end', label: 'Descarga', txt: c.final }
  ];
  ends.forEach(({ p, cls, label, txt }) => {
    const m = L.marker(p, {
      interactive: false, keyboard: false, zIndexOffset: 500,
      icon: L.divIcon({ className: '', html: `<div class="flow-end flow-end--${cls}"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] })
    });
    const detail = txt && txt !== '—' ? `<span>${escapeHtml(txt)}</span>` : '';
    m.bindTooltip(`<b>${label}</b>${detail}`, { permanent: true, direction: 'right', offset: [8, 0], className: `end-tip end-tip--${cls}` });
    m.addTo(selLayer);
  });
}

function selectEntity(type, entity, pan = true) {
  active = { type, entity };
  refreshActiveMarker();
  updateSelectionLayer();
  populatePanel(type, entity);
  openPanel();
  if (pan) panToVisible([entity.lat, entity.lng]);
}

/** Centra el punto en la parte del mapa que no tapa la ficha. */
function panToVisible(latlng) {
  const pt = map.latLngToContainerPoint(latlng);
  const size = map.getSize();
  const target = isNarrow()
    ? L.point(size.x / 2, size.y * 0.22)
    : L.point((size.x - $('panel').offsetWidth) / 2, size.y / 2);
  map.panBy(pt.subtract(target), { animate: true, duration: 0.4 });
}

function clearSelection() {
  active = null;
  refreshActiveMarker();
  if (selLayer) selLayer.clearLayers();
  closePanel();
}

function openPanel() {
  $('panel').classList.add('open');
  $('panel').setAttribute('aria-hidden', 'false');
}
function closePanel() {
  $('panel').classList.remove('open');
  $('panel').setAttribute('aria-hidden', 'true');
}

function fillLocation(e) {
  $('p-coords').textContent = `${Number(e.lat).toFixed(6)}, ${Number(e.lng).toFixed(6)}`;
  $('p-btn-gmaps').href = `https://www.google.com/maps?q=${e.lat},${e.lng}`;
}

function populatePanel(type, e) {
  const esBc = type === 'boxculvert';

  $('p-badge').textContent  = `${TYPE[type].label} ${e.id}`;
  const cuenca = e.cuenca && e.cuenca !== '—' ? e.cuenca : '';
  $('p-cuenca').textContent = cuenca ? `Cuenca ${cuenca}` : 'Sin cuenca asignada';
  $('p-name').textContent   = e.nombre || '—';

  const est = estadoInfo(e.estado);
  $('p-estado-pill').className = `pill ${est ? est.cls : ''}`;
  $('p-estado-dot').className  = `estado-dot ${est ? est.cls : ''}`;
  $('p-estado-label').textContent = e.estado || 'Sin estado';
  $('panel').style.setProperty('--st', getEstadoColor(e.estado));

  const riesgo = e.riesgo && e.riesgo !== '—' ? e.riesgo : '';
  const tag = $('p-riesgo-tag');
  tag.textContent = riesgo ? `Riesgo ${riesgo.toLowerCase()}` : 'Riesgo sin evaluar';
  tag.className = `tag ${riesgo ? 'tag--riesgo-' + normalize(riesgo) : ''}`;

  const etapaIdx = Math.max(0, ['Diagnóstico', 'Factibilidad', 'Diseño de detalle'].indexOf(e.etapa || 'Diagnóstico'));
  $('p-etapa').querySelectorAll('li').forEach((li, i) => {
    li.classList.toggle('is-done', i < etapaIdx);
    li.classList.toggle('is-current', i === etapaIdx);
  });

  const loc = e.localidad ? `${e.localidad} · ${e.localidadNombre || LOCALIDAD_NAMES[e.localidad] || ''}` : '—';
  $('p-localidad').textContent     = loc;
  $('p-barrio').textContent        = e.barrio || '—';
  $('p-longitud').textContent      = e.longitud || '—';
  $('p-tramo').textContent         = `${e.inicio || '—'} → ${e.final || '—'}`;
  $('p-seccion').textContent       = e.seccion || '—';
  $('p-revestimiento').textContent = e.revestimiento || '—';
  $('p-disenios').textContent      = e.disenios || '—';
  $('p-riesgo').textContent        = e.riesgo || '—';
  const ben = toInt(e.beneficiarios);
  $('p-beneficiarios').textContent = ben > 0 ? `${ben.toLocaleString('es-CO')} personas` : '—';

  // El trazado solo aplica a canales
  $('p-trazado-section').hidden = esBc;
  $('p-btn-draw').hidden = esBc;
  const line = hasTrazado(e);
  $('p-trazado-info').textContent = line ? `${e.trazado.length} vértices · ${lineLengthText(e.trazado)}` : 'Sin trazado registrado';
  $('p-btn-delete-trazado').hidden = !line;
  $('p-schem').innerHTML = line ? schematicSvg(e) : '';
  $('p-schem').hidden = !line;

  renderDocs(e);
  renderPhotos(e);

  const n = Array.isArray(e.comentarios) ? e.comentarios.length : 0;
  $('p-comentarios-count').hidden = n === 0;
  $('p-comentarios-count').textContent = n;
  $('p-comentarios-lbl').textContent = n ? 'Ver notas' : (isAdmin ? 'Agregar una nota' : 'Sin notas registradas');

  fillLocation(e);
  $('p-color-input').value = entityColor(e);

  $('panel').querySelector('.panel__body').scrollTop = 0;
}

/** Dibujo esquemático del trazado (forma real, escalada) con el sentido del flujo. */
function schematicSvg(c) {
  const W = 320, H = 96, PAD = 14;
  const pts = c.trazado.map(p => map.project(L.latLng(p), 18));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((W - 2 * PAD) / Math.max(maxX - minX, 1), (H - 2 * PAD) / Math.max(maxY - minY, 1));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  const xy = pts.map(p => [ox + (p.x - minX) * s, oy + (p.y - minY) * s]);
  const d = xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const color = escapeHtml(entityColor(c));
  const [sx, sy] = xy[0], [ex, ey] = xy[xy.length - 1];
  const [px, py] = xy[xy.length - 2];
  const ang = Math.atan2(ey - py, ex - px) * 180 / Math.PI;
  const ini = c.inicio && c.inicio !== '—' ? c.inicio : 'Inicio';
  const fin = c.final && c.final !== '—' ? c.final : 'Descarga';
  return `
    <svg viewBox="0 0 ${W} ${H}" class="schem__svg" role="img" aria-label="Trazado de ${escapeHtml(ini)} a ${escapeHtml(fin)}">
      <path d="${d}" class="schem__casing"/>
      <path d="${d}" class="schem__line" style="stroke:${color}"/>
      <path d="${d}" class="schem__flow flow-line"/>
      <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5" class="schem__start" style="stroke:${color}"/>
      <path d="M-6 -5 L4 0 L-6 5 Z" class="schem__end" style="fill:${color}" transform="translate(${ex.toFixed(1)} ${ey.toFixed(1)}) rotate(${ang.toFixed(1)})"/>
    </svg>
    <div class="schem__legend">
      <span><i class="schem__dot"></i>${escapeHtml(ini)}</span>
      <span class="schem__arrow">→</span>
      <span><i class="schem__tri" style="border-left-color:${color}"></i>${escapeHtml(fin)}</span>
    </div>`;
}

function lineLengthText(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += L.latLng(points[i - 1]).distanceTo(L.latLng(points[i]));
  return m >= 1000
    ? `${(m / 1000).toLocaleString('es-CO', { maximumFractionDigits: 2 })} km medidos`
    : `${Math.round(m).toLocaleString('es-CO')} m medidos`;
}

function renderDocs(e) {
  const items = [];
  const videos = (e.videos || []).map(safeUrl).filter(Boolean);
  videos.forEach((url, i) => items.push({ kind: 'video', icon: 'i-play', label: videos.length > 1 ? `Video ${i + 1}` : 'Video', url }));
  [['plano', 'Plano'], ['ficha', 'Ficha técnica'], ['informe', 'Informe']].forEach(([k, label]) => {
    const url = safeUrl(e[k]);
    if (url) items.push({ kind: 'pdf', icon: 'i-file', label, url });
  });

  const list = $('p-docs');
  if (!items.length) {
    list.innerHTML = '<li class="docs__empty">Sin documentos adjuntos.</li>';
    return;
  }
  list.innerHTML = items.map((d, i) => `
    <li><button type="button" class="doc" data-i="${i}">
      <svg class="ico"><use href="#${d.icon}"/></svg>
      <span class="doc__name">${d.label}</span>
      <span class="doc__src">${escapeHtml(hostOf(d.url))}</span>
    </button></li>`).join('');
  list.querySelectorAll('.doc').forEach(btn => {
    const d = items[Number(btn.dataset.i)];
    btn.addEventListener('click', () => openViewer(d.kind, d.url, `${d.label} · ${e.nombre}`));
  });
}

function renderPhotos(e) {
  const fotos = (e.fotos || []).map(safeUrl).filter(Boolean);
  $('p-fotos-section').hidden = fotos.length === 0;
  $('p-fotos-count').textContent = fotos.length ? `(${fotos.length})` : '';
  const box = $('p-fotos-container');
  box.innerHTML = fotos.map((url, i) =>
    `<button type="button" data-i="${i}" aria-label="Ver foto ${i + 1}"><img src="${escapeHtml(url)}" alt="" loading="lazy" /></button>`
  ).join('');
  box.querySelectorAll('img').forEach(img => img.addEventListener('error', () => { img.classList.add('is-broken'); img.title = 'No se pudo cargar la imagen'; }));
  box.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => openGallery(fotos, Number(btn.dataset.i), e.nombre));
  });
}

function initPanel() {
  $('panel-close').addEventListener('click', clearSelection);

  $('p-btn-copy').addEventListener('click', async () => {
    const text = $('p-coords').textContent;
    try { await navigator.clipboard.writeText(text); showToast('Coordenadas copiadas'); }
    catch { showToast(text); }
  });
}

/* ── Crear, editar, eliminar ─────────────────────────────── */
function requireAdmin() {
  if (isAdmin) return true;
  showToast('Ingrese con su usuario para editar.', 'warn');
  return false;
}

function initCRUD() {
  $('btn-add-canal').addEventListener('click', () => { if (requireAdmin()) startPickPoint('canal'); });
  $('btn-add-boxculvert').addEventListener('click', () => { if (requireAdmin()) startPickPoint('boxculvert'); });
  $('pick-cancel').addEventListener('click', () => cancelPickPoint(true));

  $('p-btn-edit').addEventListener('click', () => { if (requireAdmin() && active) openModal(active.entity, active.type); });
  $('p-btn-draw').addEventListener('click', () => { if (requireAdmin() && active?.type === 'canal') startDrawMode(active.entity); });
  $('p-btn-delete').addEventListener('click', () => { if (requireAdmin() && active) openConfirmDelete(active.type, active.entity); });

  $('p-btn-delete-trazado').addEventListener('click', async () => {
    if (!requireAdmin() || active?.type !== 'canal') return;
    const c = active.entity;
    const prev = c.trazado;
    c.trazado = null;
    if (await saveEntity('canal', c)) {
      applyFilters();
      populatePanel('canal', c);
      showToast(`Trazado eliminado: ${c.nombre}`);
    } else {
      c.trazado = prev;
    }
  });

  let colorTimer = null;
  $('p-color-input').addEventListener('input', (ev) => {
    if (!isAdmin || !active) return;
    const { type, entity } = active;
    entity.color = ev.target.value;
    render();
    clearTimeout(colorTimer);
    colorTimer = setTimeout(() => saveEntity(type, entity), 400);
  });
  $('p-color-reset').addEventListener('click', async () => {
    if (!isAdmin || !active) return;
    const { type, entity } = active;
    entity.color = null;
    render();
    $('p-color-input').value = entityColor(entity);
    await saveEntity(type, entity);
  });

  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-close').addEventListener('click', closeModal);
  $('modal-save').addEventListener('click', saveModal);
  $('modal-overlay').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeModal(); });

  $('confirm-cancel').addEventListener('click', () => $('confirm-overlay').classList.remove('open'));
  $('confirm-overlay').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) e.currentTarget.classList.remove('open'); });

  $('btn-add-video').addEventListener('click', () => addLinkRow('videos-group'));
  $('btn-add-foto').addEventListener('click', () => addLinkRow('fotos-group'));
}

function addLinkRow(groupId, value = '') {
  const row = document.createElement('div');
  row.className = 'link-row';
  row.innerHTML = `<input class="input" type="url" placeholder="https://" />
    <button type="button" class="link-row__remove" title="Quitar" aria-label="Quitar enlace"><svg class="ico"><use href="#i-x"/></svg></button>`;
  row.querySelector('input').value = value;
  row.querySelector('button').addEventListener('click', () => row.remove());
  $(groupId).appendChild(row);
}

const getLinks = (groupId) => [...document.querySelectorAll(`#${groupId} input`)].map(i => i.value.trim()).filter(Boolean);

const FORM_FIELDS = ['id', 'nombre', 'cuenca', 'localidad', 'barrio', 'longitud', 'inicio', 'final',
  'seccion', 'revestimiento', 'disenios', 'riesgo', 'estado', 'lat', 'lng', 'etapa', 'beneficiarios',
  'plano', 'ficha', 'informe'];

function openModal(entity, type = 'canal', presetLat, presetLng) {
  if (!isAdmin) return;
  const isEdit = !!entity;
  const esBc = type === 'boxculvert';
  editing = { id: isEdit ? entity.id : null, type };

  $('modal-title').textContent = isEdit
    ? `Editar ${TYPE[type].label.toLowerCase()} · ${entity.nombre}`
    : `Nuevo ${TYPE[type].label.toLowerCase()}`;
  $('f-id-lbl').textContent = esBc ? 'ID del box culvert *' : 'ID del canal *';
  $('modal-save').textContent = isEdit ? 'Guardar cambios' : 'Crear';
  $('modal-error').textContent = '';

  FORM_FIELDS.forEach(k => { const el = $(`f-${k}`); el.value = ''; el.classList.remove('error'); });
  $('videos-group').innerHTML = '';
  $('fotos-group').innerHTML = '';

  if (isEdit) {
    FORM_FIELDS.forEach(k => {
      const v = entity[k];
      $(`f-${k}`).value = (v === '—' || v === null || v === undefined) ? '' : v;
    });
    $('f-disenios').value = entity.disenios || 'No';
    $('f-etapa').value = entity.etapa || 'Diagnóstico';
    $('f-beneficiarios').value = toInt(entity.beneficiarios) || '';
    $('f-id').disabled = true;
    (entity.videos || []).forEach(u => addLinkRow('videos-group', u));
    (entity.fotos || []).forEach(u => addLinkRow('fotos-group', u));
  } else {
    $('f-id').disabled = false;
    $('f-disenios').value = 'No';
    $('f-etapa').value = 'Diagnóstico';
    const ids = collection(type).map(e => Number(e.id)).filter(Number.isFinite);
    $('f-id').value = ids.length ? Math.max(...ids) + 1 : 1;
    if ($('filter-localidad').value) $('f-localidad').value = $('filter-localidad').value;
    if (presetLat !== undefined) {
      $('f-lat').value = presetLat.toFixed(6);
      $('f-lng').value = presetLng.toFixed(6);
    }
  }
  if (!$('videos-group').children.length) addLinkRow('videos-group');
  if (!$('fotos-group').children.length) addLinkRow('fotos-group');

  $('modal-overlay').classList.add('open');
  $('modal').querySelector('.modal__body').scrollTop = 0;
  setTimeout(() => $('f-nombre').focus(), 30);
}

function closeModal() {
  $('modal-overlay').classList.remove('open');
  editing = { id: null, type: 'canal' };
}

async function saveModal() {
  const err = $('modal-error');
  err.textContent = '';
  const { type } = editing;
  const list = collection(type);
  const val = (k) => $(`f-${k}`).value.trim();

  const id = parseInt(val('id'), 10);
  const nombre = val('nombre');
  const localidad = parseInt(val('localidad'), 10);
  const estado = val('estado');
  const lat = parseFloat(val('lat'));
  const lng = parseFloat(val('lng'));

  FORM_FIELDS.forEach(k => $(`f-${k}`).classList.remove('error'));
  const bad = [];
  if (!Number.isFinite(id)) bad.push('id');
  if (!nombre) bad.push('nombre');
  if (!localidad) bad.push('localidad');
  if (!estado) bad.push('estado');
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) bad.push('lat');
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) bad.push('lng');
  if (bad.length) {
    bad.forEach(k => $(`f-${k}`).classList.add('error'));
    err.textContent = 'Revise los campos obligatorios marcados.';
    $(`f-${bad[0]}`).focus();
    return;
  }
  if (editing.id === null && list.some(e => Number(e.id) === id)) {
    $('f-id').classList.add('error');
    err.textContent = `Ya existe un ${TYPE[type].label.toLowerCase()} con el ID ${id}.`;
    return;
  }

  const existing = editing.id !== null ? list.find(e => e.id === editing.id) : null;
  const data = {
    id: existing ? existing.id : id,
    nombre, localidad,
    localidadNombre: LOCALIDAD_NAMES[localidad] || '',
    cuenca:        val('cuenca') || '—',
    barrio:        val('barrio') || '—',
    longitud:      val('longitud') || '—',
    inicio:        val('inicio') || '—',
    final:         val('final') || '—',
    seccion:       val('seccion') || '—',
    revestimiento: val('revestimiento') || '—',
    disenios:      val('disenios') || 'No',
    riesgo:        val('riesgo') || '—',
    estado,
    etapa:         val('etapa') || 'Diagnóstico',
    beneficiarios: parseInt(val('beneficiarios'), 10) || 0,
    lat, lng,
    trazado:     existing?.trazado || null,
    color:       existing?.color || null,
    comentarios: existing?.comentarios || [],
    videos:  getLinks('videos-group'),
    fotos:   getLinks('fotos-group'),
    plano:   val('plano') || null,
    ficha:   val('ficha') || null,
    informe: val('informe') || null
  };

  const btn = $('modal-save');
  btn.disabled = true;
  const ok = await saveEntity(type, data);
  btn.disabled = false;
  if (!ok) { err.textContent = 'No se pudo guardar en la base de datos.'; return; }

  let entity = data;
  if (existing) { Object.assign(existing, data); entity = existing; }
  else list.push(data);

  closeModal();
  applyFilters();
  showToast(`${TYPE[type].label} ${existing ? 'actualizado' : 'creado'}: ${nombre}`, 'success');
  if (filteredCanales.includes(entity) || filteredBoxculverts.includes(entity)) selectEntity(type, entity, !existing);
}

function openConfirmDelete(type, entity) {
  if (!isAdmin) return;
  $('confirm-title').textContent = `Eliminar ${TYPE[type].label.toLowerCase()}`;
  $('confirm-text').textContent = `Se eliminará «${entity.nombre}» (${TYPE[type].label} ${entity.id}) junto con sus enlaces y notas. Esta acción no se puede deshacer.`;

  const old = $('confirm-ok');
  const btn = old.cloneNode(true);
  old.replaceWith(btn);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    const ok = await removeEntity(type, entity.id);
    btn.disabled = false;
    $('confirm-overlay').classList.remove('open');
    if (!ok) return;
    const list = collection(type);
    const idx = list.indexOf(entity);
    if (idx !== -1) list.splice(idx, 1);
    clearSelection();
    applyFilters();
    showToast(`${TYPE[type].label} eliminado: ${entity.nombre}`);
  });

  $('confirm-overlay').classList.add('open');
  btn.focus();
}

/* ── Ubicar un elemento nuevo ─────────────────────────────── */
function startPickPoint(type) {
  cancelDraw(false);
  pickType = type;
  document.body.classList.add('pick-point-mode');
  $('pick-banner-text').textContent = `Haga clic en el mapa para ubicar el nuevo ${TYPE[type].label.toLowerCase()}`;
  $('pick-banner').hidden = false;
  clearSelection();
}

function cancelPickPoint(notify) {
  if (!pickType) return;
  pickType = null;
  document.body.classList.remove('pick-point-mode');
  $('pick-banner').hidden = true;
  if (notify) showToast('Ubicación cancelada');
}

function finishPickPoint(latlng) {
  const type = pickType;
  cancelPickPoint(false);
  openModal(null, type, latlng.lat, latlng.lng);
}

/* ── Dibujo de trazados ───────────────────────────────────── */
function initDrawTools() {
  $('draw-undo').addEventListener('click', () => { draw.points.pop(); refreshDrawLayer(); });
  $('draw-cancel').addEventListener('click', () => cancelDraw(true));
  $('draw-save').addEventListener('click', saveDraw);
}

function startDrawMode(canal) {
  cancelPickPoint(false);
  draw.on = true;
  draw.canal = canal;
  draw.points = Array.isArray(canal.trazado) ? canal.trazado.map(p => [...p]) : [];
  map.doubleClickZoom.disable();
  document.body.classList.add('draw-mode');
  $('draw-canal-name').textContent = canal.nombre;
  $('draw-toolbar').classList.add('visible');
  closePanel();
  refreshDrawLayer();
}

function addDrawPoint(latlng) {
  draw.points.push([parseFloat(latlng.lat.toFixed(7)), parseFloat(latlng.lng.toFixed(7))]);
  refreshDrawLayer();
}

function refreshDrawLayer() {
  if (draw.line) { map.removeLayer(draw.line); draw.line = null; }
  draw.vertices.forEach(v => map.removeLayer(v));
  draw.vertices = [];

  const n = draw.points.length;
  $('draw-pts').textContent = `${n} vértice${n === 1 ? '' : 's'}`;
  $('draw-save').disabled = n < 2;
  $('draw-undo').disabled = n === 0;
  $('draw-instructions').textContent =
    n === 0 ? 'Haga clic en el mapa para agregar vértices. Doble clic para terminar.' :
    n === 1 ? 'Agregue al menos un vértice más.' :
              `${lineLengthText(draw.points)}. Siga agregando vértices o guarde el trazado.`;

  if (!draw.canal || !n) return;
  const color = entityColor(draw.canal);
  if (n >= 2) {
    draw.line = L.polyline(draw.points, { color, weight: 4, opacity: 0.9, dashArray: '6 6', interactive: false }).addTo(map);
  }
  draw.points.forEach((p, i) => {
    const end = i === 0 || i === n - 1;
    draw.vertices.push(L.circleMarker(p, {
      radius: end ? 6 : 4, color, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false
    }).addTo(map));
  });
}

function finishDraw() {
  // El doble clic deja dos clics en el mismo sitio: se quitan vértices repetidos seguidos.
  draw.points = draw.points.filter((p, i, arr) =>
    i === 0 || Math.abs(p[0] - arr[i - 1][0]) > 1e-6 || Math.abs(p[1] - arr[i - 1][1]) > 1e-6);
  refreshDrawLayer();
  if (draw.points.length >= 2) saveDraw();
}

async function saveDraw() {
  if (!draw.canal || draw.points.length < 2) return;
  const canal = draw.canal;
  const prev = canal.trazado;
  canal.trazado = draw.points.map(p => [...p]);
  if (await saveEntity('canal', canal)) {
    showToast(`Trazado guardado: ${canal.nombre} (${canal.trazado.length} vértices)`, 'success');
    cancelDraw(false);
    applyFilters();
    if (filteredCanales.includes(canal)) selectEntity('canal', canal, false);
  } else {
    canal.trazado = prev;
  }
}

function cancelDraw(notify) {
  if (!draw.on) return;
  draw.on = false;
  draw.canal = null;
  draw.points = [];
  refreshDrawLayer();
  map.doubleClickZoom.enable();
  document.body.classList.remove('draw-mode');
  $('draw-toolbar').classList.remove('visible');
  if (notify) showToast('Dibujo cancelado');
}

/* ── Acceso de administrador ──────────────────────────────── */
function initAdmin() {
  $('btn-readonly').addEventListener('click', () => {
    if (isAdmin) {
      isAdmin = false;
      cancelDraw(false);
      cancelPickPoint(false);
      applyAdminState();
      showToast('Edición desactivada');
    } else {
      openLogin();
    }
  });

  $('login-submit').addEventListener('click', handleLogin);
  $('login-close').addEventListener('click', closeLogin);
  $('login-cancel').addEventListener('click', closeLogin);
  $('login-overlay').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeLogin(); });
  ['login-user', 'login-pass'].forEach(id => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') handleLogin(); }));
}

function openLogin() {
  $('login-user').value = '';
  $('login-pass').value = '';
  $('login-error').textContent = '';
  $('login-overlay').classList.add('open');
  setTimeout(() => $('login-user').focus(), 30);
}
function closeLogin() { $('login-overlay').classList.remove('open'); }

function handleLogin() {
  const user = $('login-user').value.trim();
  const pass = $('login-pass').value.trim();
  if (user === ADMIN_CREDENTIALS.user && pass === ADMIN_CREDENTIALS.pass) {
    isAdmin = true;
    applyAdminState();
    closeLogin();
    showToast('Edición activada', 'success');
  } else {
    $('login-error').textContent = 'Usuario o contraseña incorrectos.';
    $('login-pass').select();
  }
}

function applyAdminState() {
  document.body.classList.toggle('admin-mode', isAdmin);
  document.body.classList.toggle('readonly', !isAdmin);
  $('btn-readonly-lbl').textContent = isAdmin ? 'Edición activa' : 'Solo lectura';
  $('btn-readonly-ico').setAttribute('href', isAdmin ? '#i-unlock' : '#i-lock');
  $('btn-readonly').title = isAdmin ? 'Salir del modo edición' : 'Ingresar para editar';
  $('btn-add-canal').disabled = !isAdmin;
  $('btn-add-boxculvert').disabled = !isAdmin;

  // Los marcadores se reconstruyen para activar o desactivar el arrastre.
  if (map) render();
  if (active) populatePanel(active.type, active.entity);
}

/* ── Notas técnicas ───────────────────────────────────────── */
let notesTarget = null;   // { type, entity }

function initComentarios() {
  $('p-btn-comentarios').addEventListener('click', () => { if (active) openNotes(active.type, active.entity); });
  $('comentarios-close').addEventListener('click', closeNotes);
  $('comentarios-cerrar').addEventListener('click', closeNotes);
  $('comentarios-overlay').addEventListener('mousedown', (e) => { if (e.target === e.currentTarget) closeNotes(); });
  $('btn-add-comentario').addEventListener('click', addNote);
}

function openNotes(type, entity) {
  notesTarget = { type, entity };
  $('comentarios-title').textContent = `Notas técnicas · ${entity.nombre}`;
  $('comentario-texto').value = '';
  $('comentario-error').textContent = '';
  renderNotes();
  $('comentarios-overlay').classList.add('open');
}

function closeNotes() {
  $('comentarios-overlay').classList.remove('open');
  notesTarget = null;
}

function renderNotes() {
  const list = $('comentarios-list');
  const notes = Array.isArray(notesTarget?.entity.comentarios) ? notesTarget.entity.comentarios : [];
  if (!notes.length) {
    list.innerHTML = '<div class="notes__empty">Todavía no hay notas para este elemento.</div>';
  } else {
    list.innerHTML = [...notes]
      .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))
      .map(n => `<article class="note">
          <div class="note__meta"><strong>${escapeHtml(n.autor || 'Ingeniería')}</strong><span>${escapeHtml(formatFecha(n.fecha))}</span></div>
          <div class="note__text">${escapeHtml(n.texto || '')}</div>
        </article>`).join('');
  }
  $('comentarios-add').hidden = !isAdmin;
}

async function addNote() {
  if (!isAdmin || !notesTarget) return;
  const texto = $('comentario-texto').value.trim();
  $('comentario-error').textContent = '';
  if (!texto) { $('comentario-error').textContent = 'Escriba la nota antes de agregarla.'; return; }

  const { type, entity } = notesTarget;
  entity.comentarios = Array.isArray(entity.comentarios) ? entity.comentarios : [];
  entity.comentarios.push({ texto, autor: ADMIN_CREDENTIALS.user, fecha: new Date().toISOString() });

  const btn = $('btn-add-comentario');
  btn.disabled = true;
  const ok = await saveEntity(type, entity);
  btn.disabled = false;
  if (!ok) { entity.comentarios.pop(); return; }

  $('comentario-texto').value = '';
  renderNotes();
  if (active && active.entity === entity) populatePanel(type, entity);
  showToast('Nota agregada', 'success');
}

/* ── Visor de documentos y fotos ─────────────────────────── */
let gallery = null;   // { fotos, index, title }

function frame(url) {
  return `<iframe class="lightbox__frame" src="${escapeHtml(url)}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
}

function openViewer(kind, src, title) {
  src = safeUrl(src);
  if (!src) { showToast('El enlace no es válido.', 'warn'); return; }

  // SharePoint / OneDrive no permiten mostrarse dentro de otra página.
  if (/sharepoint\.com|onedrive\.live\.com|1drv\.ms/i.test(src)) {
    window.open(src, '_blank', 'noopener');
    return;
  }

  gallery = null;
  $('lightbox-title').textContent = title || 'Vista previa';
  $('lightbox-open').href = src;
  $('lightbox-open').hidden = false;

  const driveId = src.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/i)?.[1];
  const yt = src.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/i)?.[1];
  const vimeo = src.match(/vimeo\.com\/(?:video\/)?(\d+)/i)?.[1];

  let html;
  if (driveId)                     html = frame(`https://drive.google.com/file/d/${driveId}/preview`);
  else if (kind === 'video' && yt) html = frame(`https://www.youtube.com/embed/${yt}`);
  else if (kind === 'video' && vimeo) html = frame(`https://player.vimeo.com/video/${vimeo}`);
  else if (kind === 'video')       html = `<video class="lightbox__video" controls autoplay src="${escapeHtml(src)}"></video>`;
  else                             html = frame(src);

  $('lightbox-body').innerHTML = html;
  $('lightbox-overlay').classList.add('open');
}

function openGallery(fotos, index, title) {
  gallery = { fotos, index, title };
  showGallerySlide();
  $('lightbox-overlay').classList.add('open');
}

function showGallerySlide() {
  const { fotos, index, title } = gallery;
  const total = fotos.length;
  $('lightbox-title').textContent = `Fotografías · ${title}`;
  $('lightbox-open').href = fotos[index];
  $('lightbox-open').hidden = false;
  const body = $('lightbox-body');
  body.innerHTML = `
    <img class="lightbox__img" src="${escapeHtml(fotos[index])}" alt="Foto ${index + 1} de ${total}" />
    ${total > 1 ? `
      <button class="gallery__nav gallery__nav--prev" data-step="-1" aria-label="Anterior"><svg class="ico"><use href="#i-arrow-l"/></svg></button>
      <button class="gallery__nav gallery__nav--next" data-step="1" aria-label="Siguiente"><svg class="ico"><use href="#i-arrow-r"/></svg></button>` : ''}
    <div class="gallery__count">${index + 1} / ${total}</div>`;
  body.querySelector('img').addEventListener('error', function () {
    const msg = document.createElement('div');
    msg.className = 'lightbox__msg';
    msg.textContent = 'No se pudo cargar la imagen. Verifique que el enlace sea público.';
    this.replaceWith(msg);
  });
  body.querySelectorAll('.gallery__nav').forEach(b => b.addEventListener('click', () => stepGallery(Number(b.dataset.step))));
}

function stepGallery(step) {
  if (!gallery) return;
  gallery.index = (gallery.index + step + gallery.fotos.length) % gallery.fotos.length;
  showGallerySlide();
}

function closeViewer() {
  $('lightbox-overlay').classList.remove('open');
  $('lightbox-body').innerHTML = '';
  gallery = null;
}

function initLightbox() {
  $('lightbox-close').addEventListener('click', closeViewer);
  $('lightbox-overlay').addEventListener('mousedown', (e) => {
    if (e.target === e.currentTarget || e.target.id === 'lightbox-body') closeViewer();
  });
}

/* ── Teclado y pantalla completa ─────────────────────────── */
function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    if ($('lightbox-overlay').classList.contains('open')) {
      if (e.key === 'Escape') closeViewer();
      if (gallery && e.key === 'ArrowLeft') stepGallery(-1);
      if (gallery && e.key === 'ArrowRight') stepGallery(1);
      return;
    }

    if (e.key === 'Escape') {
      const openOverlay = document.querySelector('.modal-overlay.open');
      if (openOverlay) {
        if (openOverlay.id === 'modal-overlay') closeModal();
        else if (openOverlay.id === 'comentarios-overlay') closeNotes();
        else openOverlay.classList.remove('open');
        return;
      }
      if (draw.on) { cancelDraw(true); return; }
      if (pickType) { cancelPickPoint(true); return; }
      if (active) clearSelection();
      return;
    }

    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = document.activeElement?.tagName || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || document.querySelector('.modal-overlay.open')) return;
      e.preventDefault();
      $('canal-search').focus();
      $('canal-search').select();
    }
  });

  const fs = $('btn-fullscreen');
  if (!document.documentElement.requestFullscreen) fs.hidden = true;
  fs.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => setTimeout(() => map.invalidateSize(), 100));
}

/* ── Arranque ─────────────────────────────────────────────── */
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initApp);
else initApp();
