{
'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = v => Math.round(v * 10) / 10;
const fmt = v => Math.round(v).toLocaleString('en');
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const PLANTS = window.PLANTS;

async function getJSON(url, opt = {}, ms = 25000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {...opt, signal: c.signal});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'timed out' : e.message); }
  finally { clearTimeout(t); }
}

/* ---------- storage ---------- */
const KEY = 'siteflora.v1';
const GOALS = [
  ['prod', 'Productive garden (food)'],
  ['orn', 'Ornamental landscaping'],
  ['low', 'Low maintenance'],
  ['nat', 'Prefer native plants'],
  ['pol', 'Attract pollinators and birds'],
];
let db;
try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
if (!db || !Array.isArray(db.users)) db = {users: [], cur: null};
const newUser = name => ({id: uid(), name, defaults: {prod: true, orn: false, low: true, nat: true, pol: true, scale: 'kitchen'}, likes: [], dislikes: [], props: [], curProp: null});
if (!db.users.length) { const u = newUser('My profile'); db.users.push(u); db.cur = u.id; }
for (const u of db.users) for (const p of u.props) { p.extra ||= []; p.uzones ||= []; p.troughs ||= []; p.streams ||= []; }
const rings = p => [p.boundary, ...(p.extra || []).map(e => e.pts)].filter(r => r && r.length >= 3);
const allPts = p => rings(p).flat();
// In the iOS/Android app, also keep data in native storage: the WebView's localStorage can be cleared by the OS.
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const NP = NATIVE ? window.Capacitor.Plugins : null;
const save = () => {
  db.savedAt = Date.now();
  const j = JSON.stringify(db);
  try { localStorage.setItem(KEY, j); } catch (e) { console.warn('save failed', e); }
  if (NP?.Preferences) NP.Preferences.set({key: KEY, value: j}).catch(e => console.warn('native save failed', e));
};
const user = () => db.users.find(u => u.id === db.cur) || db.users[0];
const prop = () => { const u = user(); return u.props.find(p => p.id === u.curProp) || null; };
function newProp(u) {
  const p = {id: uid(), name: 'Property ' + (u.props.length + 1), address: '', lat: null, lon: null, cc: '', boundary: [], bsrc: '', goals: {...u.defaults}, trees: [], blds: [], wets: [], extra: [], uzones: [], troughs: [], streams: [], site: null, created: Date.now()};
  u.props.push(p); u.curProp = p.id; return p;
}

/* ---------- map ---------- */
const map = L.map('map', {zoomControl: true, maxZoom: 21, preferCanvas: true}).setView([-41, 174], 5);
const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom: 21, maxNativeZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'});
const street = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {maxZoom: 21, maxNativeZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap contributors © CARTO'});
sat.addTo(map);
let onSat = true;
$('#baseBtn').onclick = () => { onSat = !onSat; if (onSat) { map.removeLayer(street); sat.addTo(map); } else { map.removeLayer(sat); street.addTo(map); } $('#baseBtn').textContent = onSat ? 'Street map' : 'Satellite'; };
const L_zones = L.layerGroup().addTo(map), L_plants = L.layerGroup().addTo(map), L_drain = L.layerGroup().addTo(map),
  L_feat = L.layerGroup().addTo(map), L_bound = L.layerGroup().addTo(map), L_edit = L.layerGroup().addTo(map);

/* ---------- geometry ---------- */
function projFor(lat0, lon0) {
  const kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110574;
  return {f: (la, lo) => [(lo - lon0) * kx, (la - lat0) * ky], b: (x, y) => [lat0 + y / ky, lon0 + x / kx]};
}
function pip(x, y, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function segD(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
const edgeD = (x, y, poly) => { let m = Infinity; for (let i = 0; i < poly.length; i++) m = Math.min(m, segD(x, y, poly[i], poly[(i + 1) % poly.length])); return m; };
const propArea = p => { const r = rings(p); if (!r.length) return 0; const pr = projFor(r[0][0][0], r[0][0][1]); return r.reduce((t, ring) => t + area(ring.map(([la, lo]) => pr.f(la, lo))), 0); };
const MARKET_MIN = 2000; // m²: below this a market garden doesn't fit alongside a house garden
const area = poly => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const centroid = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const bbox = pts => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

/* ---------- UI: tabs, profile ---------- */
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.t));
function showTab(t) {
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  document.querySelectorAll('.tab').forEach(d => d.hidden = d.id !== 't-' + t);
  $('main').classList.toggle('wide', t === 'cal');
  setTimeout(() => map.invalidateSize(), 50);
  if (t === 'cal') renderCal();
}
$('#plantList').innerHTML = PLANTS.map(p => `<option value="${esc(p.n)}">`).join('');

function renderUsers() {
  $('#userSel').innerHTML = db.users.map(u => `<option value="${u.id}"${u.id === db.cur ? ' selected' : ''}>${esc(u.name)}</option>`).join('');
}
$('#userSel').onchange = e => { db.cur = e.target.value; save(); renderAll(); };
$('#userNewBtn').onclick = () => { $('#userNew').hidden = false; $('#userNewName').focus(); };
$('#userNewCancel').onclick = () => { $('#userNew').hidden = true; };
$('#userNewForm').onsubmit = e => {
  e.preventDefault(); const n = $('#userNewName').value.trim(); if (!n) return;
  const u = newUser(n); db.users.push(u); db.cur = u.id; save(); $('#userNew').hidden = true; $('#userNewName').value = ''; renderAll(); showTab('me');
};

// goals in priority order: the ones higher up count for more when plants are scored
const goalOrder = g => { const o = (g.order || []).filter(k => GOALS.some(x => x[0] === k)); return o.concat(GOALS.map(x => x[0]).filter(k => !o.includes(k))); };
const RANK_W = [2.2, 1.4, 1, .7, .5];
const goalW = g => { const w = {}; goalOrder(g).filter(k => g[k]).forEach((k, i) => w[k] = RANK_W[i] ?? .5); return w; };
function checks(el, goals, onch) {
  const ord = goalOrder(goals), lab = Object.fromEntries(GOALS), on = ord.filter(k => goals[k]);
  el.innerHTML = ord.map((k, i) => `<div class="goal"><label><input type="checkbox" id="${el.id}-${k}" data-k="${k}"${goals[k] ? ' checked' : ''}>${goals[k] ? `<b class="rank">${on.indexOf(k) + 1}</b>` : ''}${lab[k]}</label>
    <span class="mv"><button type="button" data-up="${i}" aria-label="Move ${esc(lab[k])} up"${i ? '' : ' disabled'}>▲</button><button type="button" data-down="${i}" aria-label="Move ${esc(lab[k])} down"${i < ord.length - 1 ? '' : ' disabled'}>▼</button></span></div>`).join('')
    + '<p class="src">Ticked goals are ranked: number 1 counts most when choosing plants. Use the arrows to reorder.</p>';
  const done = () => { save(); checks(el, goals, onch); onch && onch(); };
  el.querySelectorAll('input').forEach(i => i.onchange = () => { goals[i.dataset.k] = i.checked; done(); });
  el.querySelectorAll('[data-up],[data-down]').forEach(b => b.onclick = () => {
    const i = +(b.dataset.up ?? b.dataset.down), j = b.dataset.up != null ? i - 1 : i + 1, o = ord.slice();
    [o[i], o[j]] = [o[j], o[i]]; goals.order = o; done();
  });
}
function chips(el, arr) {
  el.innerHTML = arr.length ? arr.map((t, i) => `<span>${esc(t)}<button data-i="${i}" aria-label="Remove ${esc(t)}">×</button></span>`).join('') : '<p class="note">None yet.</p>';
  el.querySelectorAll('button').forEach(b => b.onclick = () => { arr.splice(+b.dataset.i, 1); save(); chips(el, arr); replan(); });
}
function addChip(input, arr, el) {
  const v = input.value.trim(); if (!v) return;
  if (!arr.some(x => x.toLowerCase() === v.toLowerCase())) arr.push(v);
  input.value = ''; save(); chips(el, arr); replan();
}
$('#likeForm').onsubmit = e => { e.preventDefault(); addChip($('#likeIn'), user().likes, $('#likes')); };
$('#dislikeForm').onsubmit = e => { e.preventDefault(); addChip($('#dislikeIn'), user().dislikes, $('#dislikes')); };
$('#meName').oninput = e => { user().name = e.target.value || 'Unnamed'; save(); renderUsers(); };

function renderMe() {
  const u = user();
  $('#meName').value = u.name;
  checks($('#meGoals'), u.defaults);
  chips($('#likes'), u.likes); chips($('#dislikes'), u.dislikes);
  $('#propList').innerHTML = u.props.length ? u.props.map(p => `<li><span><b>${esc(p.name)}</b><br><span class="note">${esc(p.address || 'No address')}</span></span><span class="row"><button class="ghost" data-open="${p.id}">Open</button><button class="danger" data-del="${p.id}">Delete</button></span></li>`).join('') : '<li class="note">No properties yet.</li>';
  $('#propList').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { u.curProp = b.dataset.open; save(); renderAll(); showTab('prop'); });
  $('#propList').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (b.dataset.sure) { u.props = u.props.filter(p => p.id !== b.dataset.del); if (u.curProp === b.dataset.del) u.curProp = u.props[0]?.id || null; save(); renderAll(); }
    else { b.dataset.sure = 1; b.textContent = 'Confirm delete'; }
  });
}
$('#delUser').onclick = e => {
  const b = e.target;
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirm: delete profile and its properties'; return; }
  db.users = db.users.filter(u => u.id !== db.cur);
  if (!db.users.length) db.users.push(newUser('My profile'));
  db.cur = db.users[0].id; delete b.dataset.sure; b.textContent = 'Delete profile'; save(); renderAll();
};
$('#exp').onclick = async () => {
  if (NP?.Filesystem && NP?.Share) {
    try {
      const w = await NP.Filesystem.writeFile({path: 'siteflora-backup.json', data: JSON.stringify(db, null, 1), directory: 'CACHE', encoding: 'utf8'});
      await NP.Share.share({title: 'SiteFlora backup', url: w.uri});
    } catch (e) { flash('Could not export: ' + e.message); }
    return;
  }
  const blob = new Blob([JSON.stringify(db, null, 1)], {type: 'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'siteflora-backup.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#imp').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.users)) throw new Error('not a SiteFlora backup');
    for (const u of d.users) { const i = db.users.findIndex(x => x.id === u.id); if (i >= 0) db.users[i] = u; else db.users.push(u); }
    db.cur = d.cur || db.cur; save(); renderAll(); flash('Backup imported.');
  } catch (err) { flash('Could not import: ' + err.message); }
  e.target.value = '';
};

/* ---------- property panel ---------- */
function renderPropSel() {
  const u = user();
  $('#propSel').innerHTML = u.props.length ? u.props.map(p => `<option value="${p.id}"${p.id === u.curProp ? ' selected' : ''}>${esc(p.name)}</option>`).join('') : '<option value="">No saved properties</option>';
}
$('#propSel').onchange = e => { user().curProp = e.target.value; save(); renderAll(); };
$('#propNew').onclick = () => { newProp(user()); save(); renderAll(); $('#addr').focus(); };
$('#propName').oninput = e => { const p = prop() || newProp(user()); p.name = e.target.value || 'Untitled'; save(); renderPropSel(); };

$('#addrForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('#addr').value.trim(); if (!q) return;
  const out = $('#addrResults'); out.innerHTML = '<li class="note">Searching…</li>';
  let res = [];
  try {
    const d = await getJSON('https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=en&q=' + encodeURIComponent(q), {}, 12000);
    res = d.map(r => ({label: r.display_name, lat: +r.lat, lon: +r.lon, cc: (r.address?.country_code || '').toLowerCase()}));
  } catch (err) { console.warn('nominatim', err); }
  if (!res.length) {
    try {
      const d = await getJSON('https://photon.komoot.io/api/?limit=5&q=' + encodeURIComponent(q), {}, 12000);
      res = d.features.map(f => { const p = f.properties; return {label: [p.name, [p.housenumber, p.street].filter(Boolean).join(' '), p.city || p.district, p.state, p.country].filter(Boolean).join(', '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], cc: (p.countrycode || '').toLowerCase()}; });
    } catch (err) { console.warn('photon', err); }
  }
  if (!res.length) { out.innerHTML = '<li class="note">No match. Try adding the suburb, city and country.</li>'; return; }
  out.innerHTML = res.map((r, i) => `<li><button data-i="${i}">${esc(r.label)}</button></li>`).join('');
  out.querySelectorAll('button').forEach(b => b.onclick = () => pickAddress(res[+b.dataset.i]));
};
async function pickAddress(r) {
  let p = prop(); if (!p) p = newProp(user());
  if (p.site || p.boundary.length) { p = newProp(user()); }
  Object.assign(p, {address: r.label, lat: r.lat, lon: r.lon, cc: r.cc, boundary: [], extra: [], uzones: [], troughs: [], streams: [], bsrc: '', site: null, plan: null});
  if (/^Property \d+$/.test(p.name)) p.name = r.label.split(',').slice(0, 2).join(',').trim();
  $('#addrResults').innerHTML = '';
  save(); renderAll();
  map.setView([r.lat, r.lon], 19);
  await findParcel();
}

$('#soilTex').onchange = $('#soilPh').onchange = () => { const p = prop(); if (!p) return; p.soilOv = {tex: $('#soilTex').value, ph: $('#soilPh').value}; save(); replan(); };
/* ---------- boundary ---------- */
let undoStack = [];
const snap = () => { const p = prop(); if (!p) return; undoStack.push(JSON.stringify({boundary: p.boundary, bsrc: p.bsrc, bsrcText: p.bsrcText, trees: p.trees, blds: p.blds, wets: p.wets, extra: p.extra, uzones: p.uzones, troughs: p.troughs, streams: p.streams})); if (undoStack.length > 30) undoStack.shift(); $('#undo').disabled = false; };
$('#undo').onclick = () => { const p = prop(); const s = undoStack.pop(); if (!p || !s) return; Object.assign(p, JSON.parse(s)); $('#undo').disabled = !undoStack.length; save(); drawProp(); replan(); };

async function linzParcel(lat, lon) {
  const u = 'https://services.arcgis.com/xdsHIIxuCWByZiCB/ArcGIS/rest/services/LINZ_NZ_Primary_Parcels/FeatureServer/0/query?geometry=' + lon + ',' + lat + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=appellation,parcel_intent,calc_area&returnGeometry=true&outSR=4326&f=geojson';
  const d = await getJSON(u, {}, 15000);
  const fs = (d.features || []).filter(f => f.geometry && /Polygon/.test(f.geometry.type));
  fs.sort((a, b) => (a.properties.calc_area || 1e12) - (b.properties.calc_area || 1e12));
  const f = fs.find(f => !/road|hydro/i.test(f.properties.parcel_intent || '')) || fs[0];
  if (!f) return null;
  const g = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
  const ring = g.map(([lo, la]) => [la, lo]); ring.pop();
  return {ring, name: f.properties.appellation || 'parcel', area: f.properties.calc_area};
}
async function findParcel() {
  const p = prop(); if (!p || p.lat == null) return;
  $('#bSrc').textContent = 'Looking up parcel boundary…';
  let ring = null, src = '';
  if (p.cc === 'nz') {
    try {
      const u = 'https://services.arcgis.com/xdsHIIxuCWByZiCB/ArcGIS/rest/services/LINZ_NZ_Primary_Parcels/FeatureServer/0/query?geometry=' + p.lon + ',' + p.lat + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=appellation,parcel_intent,calc_area&returnGeometry=true&outSR=4326&f=geojson';
      const d = await getJSON(u, {}, 15000);
      const fs = (d.features || []).filter(f => f.geometry && /Polygon/.test(f.geometry.type));
      fs.sort((a, b) => (a.properties.calc_area || 1e12) - (b.properties.calc_area || 1e12));
      const f = fs.find(f => !/road|hydro/i.test(f.properties.parcel_intent || '')) || fs[0];
      if (f) {
        const g = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
        ring = g.map(([lo, la]) => [la, lo]); ring.pop();
        src = 'LINZ NZ Primary Parcels' + (f.properties.appellation ? ' (' + f.properties.appellation + ')' : '') + '. Survey boundaries are accurate to well under a metre in towns, but the address point can land on the wrong parcel: check it lines up with your fences.';
      }
    } catch (e) { console.warn('parcel', e); }
  }
  if (!ring) {
    const pr = projFor(p.lat, p.lon);
    ring = [[-12, -18], [12, -18], [12, 18], [-12, 18]].map(([x, y]) => pr.b(x, y));
    src = 'Draft 24 × 36 m box, not your real boundary. ' + (p.cc === 'nz' ? 'The parcel lookup found nothing at this point.' : 'Free parcel data isn\'t available for this country.') + ' Drag the corners onto your property lines, or draw a new outline.';
    p.bsrc = 'draft';
  } else p.bsrc = 'parcel';
  snap();
  p.boundary = ring; p.bsrcText = src; save(); drawProp();
  if (ring) map.fitBounds(L.latLngBounds(ring), {padding: [24, 24], maxZoom: 21});
}
$('#bFind').onclick = findParcel;

let mode = null, temp = [], tempLine = null;
function setMode(m, text) {
  mode = m; temp = []; if (tempLine) { tempLine.remove(); tempLine = null; }
  L_edit.clearLayers();
  const BTN = {edit: 'bEdit', boundary: 'bDraw', parcel: 'bAdd', tree: 'addTree', bld: 'addBld', wet: 'addWet', trough: 'addTrough', uzone: 'addZone', stream: 'addStream'};
  Object.values(BTN).forEach(id => $('#' + id).setAttribute('aria-pressed', false));
  const h = $('#hint');
  if (!m) { h.hidden = true; map.getContainer().style.cursor = ''; return; }
  BTN[m] && $('#' + BTN[m]).setAttribute('aria-pressed', true);
  const fin = (m === 'boundary' || m === 'bld' || m === 'uzone' || m === 'stream') ? '<button id="hFin">Finish shape</button>' : '<button id="hFin">Done</button>';
  const gps = m !== 'edit' && m !== 'parcel' && navigator.geolocation ? '<button id="hGps">Use my location</button>' : '';
  h.innerHTML = `<span id="hTxt">${esc(text)}</span>${gps}${fin}<button id="hCan" class="ghost" style="color:#fff;border-color:#fff">Cancel</button>`;
  h.hidden = false; map.getContainer().style.cursor = 'crosshair';
  $('#hCan').onclick = () => { setMode(null); drawProp(); };
  $('#hFin').onclick = finishShape;
  if ($('#hGps')) $('#hGps').onclick = () => {
    flashHint('Finding your location…');
    navigator.geolocation.getCurrentPosition(pos => {
      const ll = [pos.coords.latitude, pos.coords.longitude], acc = Math.round(pos.coords.accuracy);
      L.circle(ll, {radius: acc, color: '#4285f4', weight: 1, fillOpacity: .12, interactive: false}).addTo(L_edit);
      map.panTo(ll); placeAt(ll);
      flashHint(`Placed at your location (accurate to about ${acc} m${acc > 15 ? ': drag the map and click to fine-tune if needed' : ''}). ` + text);
    }, err => flashHint('Location unavailable: ' + err.message), {enableHighAccuracy: true, timeout: 20000, maximumAge: 0});
  };
  if (m === 'edit') editVerts();
}
function finishShape() {
  const p = prop();
  if (p && mode === 'stream' && temp.length >= 2) { snap(); p.streams.push({id: uid(), pts: temp.slice(), w: +($('#streamW')?.value || 1)}); save(); }
  else if (p && temp.length >= 3) {
    snap();
    if (mode === 'boundary') { p.boundary = temp.slice(); p.bsrc = 'drawn'; p.bsrcText = 'Drawn by you.'; }
    if (mode === 'bld') p.blds.push({id: uid(), pts: temp.slice(), h: 5});
    if (mode === 'uzone') p.uzones.push({id: uid(), pts: temp.slice(), type: uzoneType});
    save();
  }
  setMode(null); drawProp(); replan();
}
map.on('click', e => placeAt([e.latlng.lat, e.latlng.lng]));
function placeAt(ll) {
  const p = prop(); if (!mode || !p) return;
  if (mode === 'boundary' || mode === 'bld' || mode === 'uzone' || mode === 'stream') {
    temp.push(ll);
    if (tempLine) tempLine.setLatLngs(temp); else tempLine = L.polyline(temp, {color: '#f4c430', weight: 3, dashArray: '6 4'}).addTo(L_edit);
    L.circleMarker(ll, {radius: 5, color: '#16241a', fillColor: '#f4c430', fillOpacity: 1}).addTo(L_edit);
  } else if (mode === 'parcel') {
    if (p.cc !== 'nz') { flashHint('Parcel lookup only works in New Zealand. Use Draw new, or draw a zone instead.'); return; }
    flashHint('Looking up the parcel here…');
    linzParcel(ll[0], ll[1]).then(r => {
      if (!r) { flashHint('No parcel found at that point.'); return; }
      snap(); p.extra.push({id: uid(), pts: r.ring, name: r.name}); save(); drawProp(); replan();
      flashHint(`Added ${r.name}${r.area ? ' (' + (r.area >= 10000 ? r1(r.area / 10000) + ' ha' : fmt(r.area) + ' m²') + ')' : ''}. Click another parcel or press Done, then re-run the analysis.`);
    }).catch(e => flashHint('Parcel lookup failed: ' + e.message));
  } else if (mode === 'trough') { snap(); p.troughs.push({id: uid(), lat: ll[0], lon: ll[1]}); save(); drawProp(); replan(); }
  else if (mode === 'tree') { snap(); p.trees.push({id: uid(), lat: ll[0], lon: ll[1], h: 8, r: 3}); save(); drawProp(); replan(); }
  else if (mode === 'wet') { snap(); p.wets.push({id: uid(), lat: ll[0], lon: ll[1]}); save(); drawProp(); replan(); }
}
function editVerts() {
  const p = prop(); if (!p || !p.boundary.length) return;
  const icon = L.divIcon({className: 'vtx'});
  p.boundary.forEach((v, i) => {
    const mk = L.marker(v, {draggable: true, icon, keyboard: true, title: 'Boundary corner ' + (i + 1)}).addTo(L_edit);
    mk.on('dragstart', snap);
    mk.on('drag', ev => { p.boundary[i] = [ev.latlng.lat, ev.latlng.lng]; boundPoly && boundPoly.setLatLngs(p.boundary); });
    mk.on('dragend', () => { if (p.bsrc === 'parcel') { p.bsrc = 'adjusted'; p.bsrcText = 'Parcel boundary, adjusted by you.'; } else if (p.bsrc === 'draft') { p.bsrc = 'adjusted'; p.bsrcText = 'Adjusted by you from a draft box.'; } save(); renderFeat(); replan(); });
  });
}
$('#bEdit').onclick = () => mode === 'edit' ? setMode(null) : setMode('edit', 'Drag the yellow corners onto your property lines.');
$('#bDraw').onclick = () => setMode('boundary', 'Click each corner of your property in order, then Finish.');
$('#addTree').onclick = () => setMode('tree', 'Click on each existing tree you want to keep. Assumed 8 m tall, 3 m canopy radius.');
$('#addBld').onclick = () => setMode('bld', 'Click the corners of the building or shed, then Finish.');
$('#addWet').onclick = () => setMode('wet', 'Click where water sits after rain.');
$('#addTrough').onclick = () => setMode('trough', 'Click each stock water trough.');
$('#addStream').onclick = () => setMode('stream', 'Click along the stream from one end to the other, then Finish. Extend past the boundary if it runs off the property.');
$('#bAdd').onclick = () => setMode('parcel', 'Click inside each neighbouring parcel that belongs to this property.');
let uzoneType = 'vegx';
$('#addZone').onclick = () => { uzoneType = $('#zoneType').value; setMode('uzone', 'Click the corners of the ' + UZ_TYPES[uzoneType].toLowerCase() + ', then Finish.'); };
function flashHint(t) { const el = $('#hTxt'); if (el) el.textContent = t; else flash(t); }

let boundPoly = null;
function drawProp() {
  L_bound.clearLayers(); L_feat.clearLayers(); boundPoly = null;
  const p = prop();
  if (p && p.boundary.length) {
    const dashed = p.bsrc === 'draft';
    boundPoly = L.polygon(p.boundary, {color: dashed ? '#f4c430' : '#ffffff', weight: 3, dashArray: dashed ? '8 6' : null, fill: false, interactive: false}).addTo(L_bound);
  }
  if (p) {
    p.extra.forEach(e => L.polygon(e.pts, {color: '#ffffff', weight: 3, fill: false}).bindTooltip(esc(e.name || 'Added parcel')).addTo(L_bound));
    p.uzones.forEach(z => L.polygon(z.pts, {color: '#f4c430', weight: 2, dashArray: '4 4', fill: false}).bindTooltip('Your zone: ' + esc(UZ_TYPES[z.type] || z.type)).addTo(L_bound));
    const sline = (pts, own) => L.polyline(pts, {color: '#5ec8ff', weight: own ? 5 : 4, opacity: .95}).bindTooltip(own ? 'Stream (you drew)' : 'Stream from OpenStreetMap').addTo(L_feat);
    p.streams.forEach(st => sline(st.pts, 1));
    (p.site?.osm?.streams || []).forEach(st => sline(st.pts, 0));
    p.troughs.forEach(t => L.circleMarker([t.lat, t.lon], {radius: 7, color: '#fff', weight: 2, fillColor: '#5b8fb0', fillOpacity: 1}).bindTooltip('Water trough').addTo(L_feat));
  }
  if (p) {
    p.trees.forEach(t => L.circle([t.lat, t.lon], {radius: t.r, color: '#0b3d1c', weight: 2, fillColor: '#2f7d3a', fillOpacity: .35}).bindTooltip('Existing tree (you added)').addTo(L_feat));
    p.blds.forEach(b => L.polygon(b.pts, {color: '#f4f4f4', weight: 2, fillColor: '#777', fillOpacity: .5}).bindTooltip('Building (you added)').addTo(L_feat));
    p.wets.forEach(w => L.circleMarker([w.lat, w.lon], {radius: 8, color: '#fff', weight: 2, fillColor: '#3a8fd6', fillOpacity: .9}).bindTooltip('Wet spot').addTo(L_feat));
    const o = p.site?.osm;
    if (o) {
      o.blds.forEach(b => L.polygon(b.pts, {color: '#ddd', weight: 1, fillColor: '#555', fillOpacity: .35, interactive: false}).addTo(L_feat));
      o.trees.forEach(t => L.circle([t.lat, t.lon], {radius: t.r, color: '#0b3d1c', weight: 1, fillColor: '#2f7d3a', fillOpacity: .25, interactive: false}).addTo(L_feat));
    }
  }
  renderFeat();
}
function renderFeat() {
  const p = prop();
  $('#bSrc').textContent = p ? (p.bsrcText || (p.lat == null ? 'No boundary yet. Find an address first.' : 'No boundary yet.')) : 'No boundary yet. Find an address first.';
  $('#bSrc').className = 'note' + (p?.bsrc === 'draft' ? ' guess' : '');
  if (!p) { $('#featList').innerHTML = ''; return; }
  const items = [
    ...p.trees.map((t, i) => ['trees', t.id, 'Tree ' + (i + 1) + ' (' + t.h + ' m)']),
    ...p.blds.map((b, i) => ['blds', b.id, 'Building ' + (i + 1)]),
    ...p.wets.map((w, i) => ['wets', w.id, 'Wet spot ' + (i + 1)]),
    ...p.troughs.map((w, i) => ['troughs', w.id, 'Water trough ' + (i + 1)]),
    ...p.streams.map((w, i) => ['streams', w.id, 'Stream ' + (i + 1) + ' (you drew)']),
    ...p.extra.map(e => ['extra', e.id, 'Added parcel: ' + (e.name || 'parcel')]),
  ];
  $('#featList').innerHTML = items.map(([k, id, l]) => `<li><span>${esc(l)}</span><button class="ghost" data-k="${k}" data-id="${id}">Remove</button></li>`).join('');
  $('#featList').querySelectorAll('button').forEach(b => b.onclick = () => { snap(); p[b.dataset.k] = p[b.dataset.k].filter(x => x.id !== b.dataset.id); save(); drawProp(); replan(); });
  const opts = t => Object.entries(UZ_TYPES).map(([k, l]) => `<option value="${k}"${k === t ? ' selected' : ''}>${esc(l)}</option>`).join('');
  $('#zoneList').innerHTML = p.uzones.map((z, i) => `<li><select data-id="${z.id}" aria-label="Type of zone ${i + 1}">${opts(z.type)}</select><button class="ghost" data-id="${z.id}">Remove</button></li>`).join('');
  $('#zoneList').querySelectorAll('select').forEach(sel => sel.onchange = () => { snap(); p.uzones.find(z => z.id === sel.dataset.id).type = sel.value; save(); drawProp(); replan(); });
  $('#zoneList').querySelectorAll('button').forEach(b => b.onclick = () => { snap(); p.uzones = p.uzones.filter(z => z.id !== b.dataset.id); save(); drawProp(); replan(); });
}

/* ---------- analysis ---------- */
function step(id, text, st) {
  let li = document.getElementById('st-' + id);
  if (!li) { li = document.createElement('li'); li.id = 'st-' + id; $('#steps').append(li); }
  li.className = st; li.textContent = text;
}
$('#analyse').onclick = analyse;
async function analyse() {
  const p = prop();
  if (!p || p.boundary.length < 3) { flash('Find an address and set a boundary first.'); return; }
  $('#analyse').disabled = true; $('#steps').innerHTML = '';
  const [cLat, cLon] = centroid(allPts(p));
  const site = {at: Date.now(), lat: cLat, lon: cLon, notes: []};
  const jobs = [
    ['clim', 'Climate history (2015–2024)', () => climate(cLat, cLon).then(v => site.climate = v)],
    ['fc', 'Current weather and 7-day forecast', () => forecast(cLat, cLon).then(v => site.fc = v)],
    ['soil', 'Soil properties', () => soil(cLat, cLon).then(v => site.soil = v)],
    ['elev', 'Elevation and slope', () => elevation(p).then(v => site.elev = v)],
    ['osm', 'Buildings and mapped trees', () => osm(p).then(v => site.osm = v)],
  ];
  jobs.forEach(([id, t]) => step(id, t + '…', 'run'));
  await Promise.all(jobs.map(([id, t, f]) => f().then(() => step(id, t, 'ok')).catch(e => { console.warn(id, e); step(id, t + ': failed (' + e.message + '). The plan uses defaults for this.', 'bad'); })));
  if (!site.osm && p.site?.osm) { site.osm = p.site.osm; step('osm', 'Buildings and mapped trees: servers busy, kept the data from your last analysis', 'bad'); }
  p.site = site; save();
  $('#analyse').disabled = false; $('#analyse').textContent = 'Refresh data and plan';
  drawProp(); replan(); showTab('plan');
  map.fitBounds(L.latLngBounds(allPts(p)), {padding: [24, 24], maxZoom: 21});
}

async function climate(lat, lon) {
  const d = await getJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=2015-01-01&end_date=2024-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`, {}, 40000);
  const t = d.daily.time, mx = d.daily.temperature_2m_max, mn = d.daily.temperature_2m_min, pr = d.daily.precipitation_sum;
  const mon = Array.from({length: 12}, () => ({mx: 0, mn: 0, n: 0, p: 0}));
  const years = {};
  const south = lat < 0;
  for (let i = 0; i < t.length; i++) {
    if (mn[i] == null) continue;
    const y = +t[i].slice(0, 4), m = +t[i].slice(5, 7) - 1, doy = Math.floor((Date.UTC(y, m, +t[i].slice(8, 10)) - Date.UTC(y, 0, 1)) / 864e5);
    const M = mon[m]; M.mx += mx[i]; M.mn += mn[i]; M.p += pr[i] || 0; M.n++;
    const Y = years[y] ||= {min: 99, frost: 0, hot: 0, rain: 0, lastSpring: null, firstAut: null};
    Y.min = Math.min(Y.min, mn[i]); Y.rain += pr[i] || 0;
    if (mx[i] >= 30) Y.hot++;
    if (mn[i] <= 0) {
      Y.frost++;
      const springHalf = south ? m >= 6 : m < 7;
      if (springHalf) Y.lastSpring = doy; else if (Y.firstAut == null) Y.firstAut = doy;
    }
  }
  const ys = Object.values(years), avg = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const med = a => { const s = a.filter(v => v != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const extMin = avg(ys.map(y => y.min));
  const F = extMin * 9 / 5 + 32, zn = clamp(Math.floor((F + 60) / 10) + 1, 1, 13), sub = ((F + 60) % 10 + 10) % 10 < 5 ? 'a' : 'b';
  const frostYears = ys.filter(y => y.frost > 0).length;
  const months = mon.map(M => ({mx: M.mx / M.n, mn: M.mn / M.n, p: M.p / 10}));
  return {
    months, extMin, zone: zn, zsub: sub, zoneNum: zn + (sub === 'b' ? .5 : 0),
    rain: avg(ys.map(y => y.rain)), frostDays: avg(ys.map(y => y.frost)), hotDays: avg(ys.map(y => y.hot)), frostYears, nYears: ys.length,
    lastSpring: med(ys.map(y => y.lastSpring)), firstAut: med(ys.map(y => y.firstAut)),
    warmMonths: months.filter(m => m.mx >= 22).length, elevModel: d.elevation,
  };
}
async function forecast(lat, lon) {
  const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code&hourly=soil_temperature_6cm,soil_moisture_3_to_9cm&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,uv_index_max&timezone=auto&forecast_days=7`);
  const h = d.hourly, now = d.current.time.slice(0, 13);
  let i = h.time.findIndex(x => x.slice(0, 13) === now); if (i < 0) i = 0;
  return {at: Date.now(), tz: d.timezone, cur: d.current, soilT: h.soil_temperature_6cm[i], soilM: h.soil_moisture_3_to_9cm[i], daily: d.daily};
}
// SoilGrids: the REST point API has been returning empty values, so read the WCS GeoTIFF tiles directly.
async function wcsValue(cov, lat, lon, d = .003) {
  const u = `https://maps.isric.org/mapserv?map=/map/${cov.split('_')[0]}.map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${cov}&FORMAT=image/tiff&SUBSET=long(${lon - d},${lon + d})&SUBSET=lat(${lat - d},${lat + d})&SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326&OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/4326`;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
  let buf; try { const r = await fetch(u, {signal: c.signal}); if (!r.ok) throw new Error('HTTP ' + r.status); buf = await r.arrayBuffer(); } finally { clearTimeout(t); }
  const dv = new DataView(buf), le = dv.getUint16(0) === 0x4949;
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  const ifd = u32(4), n = u16(ifd), tag = {};
  for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12, ty = u16(o + 2); tag[u16(o)] = ty === 3 ? u16(o + 8) : u32(o + 8); }
  const w = tag[256], h = tag[257], tw = tag[322] || w, comp = tag[259], pred = tag[317] || 1;
  const off = tag[324] ?? tag[273], len = tag[325] ?? tag[279];
  let raw = buf.slice(off, off + len);
  if (comp === 8 || comp === 32946) raw = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  else if (comp !== 1) throw new Error('unsupported soil tile format');
  const rv = new DataView(raw), vals = [];
  for (let y = 0; y < h; y++) { let acc = 0; for (let x = 0; x < tw; x++) { const v = rv.getInt16((y * tw + x) * 2, true); acc = pred === 2 ? (acc + v) << 16 >> 16 : v; if (x < w) vals.push(acc); } }
  // nearest pixel with data (0 = no data, e.g. built-up land)
  let best = null;
  const kmx = 2 * d * 111.32 * Math.cos(lat * RAD) / w, kmy = 2 * d * 110.57 / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = vals[y * w + x]; if (v <= 0) continue;
    const dist = Math.hypot((x - (w - 1) / 2) * kmx, (y - (h - 1) / 2) * kmy);
    if (!best || dist < best.dist) best = {v, dist};
  }
  return best;
}
async function soil(lat, lon) {
  const props = {clay: 10, sand: 10, silt: 10, phh2o: 10, soc: 10};
  let d = null;
  for (const span of [.003, .03, .08]) { const r = await wcsValue('clay_5-15cm_mean', lat, lon, span); if (r) { d = span; break; } }
  if (!d) throw new Error('no SoilGrids data within about 8 km (it skips built-up areas)');
  const o = {};
  await Promise.all(Object.keys(props).map(async k => { const r = await wcsValue(k + '_5-15cm_mean', lat, lon, d); o[k] = r ? r.v / props[k] : null; if (k === 'clay' && r) o.dist = r.dist; }));
  return o; // clay/sand/silt %, phh2o pH, soc g/kg at 5–15 cm
}
async function elevation(p) {
  const [la0, lo0] = centroid(allPts(p)), pr = projFor(la0, lo0);
  const pts = allPts(p).map(v => pr.f(...v)), b = bbox(pts);
  const span = Math.max(b[2] - b[0], b[3] - b[1], 120) / 2 + 30, n = 9;
  const xs = [], ys = [], lats = [], lons = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -span + 2 * span * i / (n - 1), y = -span + 2 * span * j / (n - 1);
    xs.push(x); ys.push(y); const [la, lo] = pr.b(x, y); lats.push(la.toFixed(6)); lons.push(lo.toFixed(6));
  }
  const d = await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lons.join(',')}`);
  return {la0, lo0, span, n, e: d.elevation};
}
async function osm(p) {
  const b = bbox(allPts(p).map(([la, lo]) => [lo, la])), pad = .0004;
  const bb = [b[1] - pad, b[0] - pad, b[3] + pad, b[2] + pad].map(v => v.toFixed(6)).join(',');
  const q = `[out:json][timeout:25];(way["building"](${bb});node["natural"="tree"](${bb});way["natural"~"^(wood|scrub|tree_row)$"](${bb});way["landuse"="forest"](${bb});way["waterway"~"^(stream|river|brook|ditch|drain|canal|tidal_channel)$"](${bb}););out geom;`;
  let d = null, err;
  // public Overpass servers are often busy; try several, with one retry on the main one
  for (const ep of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter']) {
    try { d = await getJSON(ep + '?data=' + encodeURIComponent(q), {}, 25000); if (!Array.isArray(d.elements)) throw new Error('bad response'); break; }
    catch (e) { err = e; d = null; await new Promise(r => setTimeout(r, 1500)); }
  }
  if (!d) throw err;
  const blds = [], trees = [], woods = [], streams = [];
  for (const el of d.elements) {
    const tg = el.tags || {};
    if (el.type === 'way' && tg.building && el.geometry) {
      let h = parseFloat(tg.height), hs = 'tagged';
      if (!h && tg['building:levels']) { h = +tg['building:levels'] * 3 + 1; hs = 'levels'; }
      if (!h) { h = /garage|shed|carport|roof/.test(tg.building) ? 3 : 5.5; hs = 'assumed'; }
      const pts = el.geometry.map(g => [g.lat, g.lon]); pts.pop();
      blds.push({pts, h, hs, type: tg.building});
    } else if (el.type === 'node' && tg.natural === 'tree') {
      const h = parseFloat(tg.height) || 8, r = (parseFloat(tg.diameter_crown) || 6) / 2;
      trees.push({lat: el.lat, lon: el.lon, h, r, osm: 1});
    } else if (el.type === 'way' && tg.waterway && el.geometry) {
      streams.push({pts: el.geometry.map(g => [g.lat, g.lon]), type: tg.waterway, name: tg.name || '', w: parseFloat(tg.width) || (tg.waterway === 'river' ? 8 : tg.waterway === 'stream' ? 2 : 1)});
    } else if (el.type === 'way' && el.geometry) {
      const pts = el.geometry.map(g => [g.lat, g.lon]);
      if (tg.natural === 'tree_row') pts.forEach((g, i) => i % 2 || trees.push({lat: g[0], lon: g[1], h: 8, r: 3, osm: 1}));
      else { pts.pop(); woods.push({pts, h: 10}); }
    }
  }
  return {blds, trees, woods, streams};
}

/* refresh forecast when an older analysis is opened */
async function refreshForecast(p) {
  if (!p?.site?.fc || Date.now() - p.site.fc.at < 3 * 3600e3) return;
  try { p.site.fc = await forecast(p.site.lat, p.site.lon); save(); if (prop() === p) replan(); } catch (e) { console.warn('forecast refresh', e); }
}

/* ---------- soil helpers ---------- */
function texture(s) {
  if (!s || s.clay == null) return null;
  const {clay: c, sand: a, silt: i} = s;
  if (c >= 40) return i >= 40 ? 'Silty clay' : a > 45 ? 'Sandy clay' : 'Clay';
  if (c >= 27) return a > 45 ? 'Sandy clay loam' : i >= 40 ? 'Silty clay loam' : 'Clay loam';
  if (a >= 85) return 'Sand';
  if (a >= 70) return 'Loamy sand';
  if (i >= 80) return 'Silt';
  if (i >= 50) return 'Silt loam';
  if (a >= 52) return 'Sandy loam';
  return 'Loam';
}
function drainClass(s) {
  if (!s || s.clay == null) return {k: 'unknown', t: 'Unknown: assume moderate until you test'};
  if (s.sand >= 70) return {k: 'fast', t: 'Free-draining: dries out quickly'};
  if (s.clay >= 35) return {k: 'slow', t: 'Slow-draining: waterlogs after heavy rain'};
  if (s.clay >= 27) return {k: 'modslow', t: 'Moderate to slow drainage'};
  return {k: 'mod', t: 'Moderate drainage'};
}

const TEX = {Sand: [5, 90, 5], 'Sandy loam': [12, 65, 23], Loam: [20, 40, 40], 'Silt loam': [15, 20, 65], 'Clay loam': [33, 32, 35], Clay: [50, 20, 30]};
function soilOf(p) {
  const o = p.soilOv;
  if (o && (o.tex || o.ph)) {
    const base = p.site?.soil ? {...p.site.soil} : {clay: 20, sand: 40, silt: 40, phh2o: 6.5, soc: null};
    if (o.tex && TEX[o.tex]) [base.clay, base.sand, base.silt] = TEX[o.tex];
    if (o.ph) base.phh2o = +o.ph;
    base.user = true; return base;
  }
  return p.site?.soil || null;
}
/* ---------- sun ---------- */
const RAD = Math.PI / 180;
function sunPositions(lat, decl) {
  const out = [], phi = lat * RAD, d = decl * RAD;
  for (let H = -180; H <= 180; H += 7.5) {
    const h = H * RAD;
    const alt = Math.asin(Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(h));
    if (alt < 4 * RAD) continue;
    const az = Math.atan2(-Math.sin(h), Math.tan(d) * Math.cos(phi) - Math.sin(phi) * Math.cos(h));
    out.push({tan: Math.tan(alt), dx: Math.sin(az), dy: Math.cos(az)});
  }
  return out;
}

/* ---------- plan engine ---------- */
const ZONES = {
  veg: ['Vegetable beds', '#e8a33d'], market: ['Market garden', '#d9822b'], herb: ['Kitchen herbs', '#b48cd6'], orchard: ['Fruit trees and berries', '#d9534f'],
  sunbed: ['Sunny beds', '#f4d35e'], partbed: ['Part-shade beds', '#8cc084'], shadebed: ['Shade garden', '#3f7f6a'],
  border: ['Boundary screen planting', '#2e6b3e'], rain: ['Rain garden', '#3a8fd6'], open: ['Open lawn or patio', '#d6ecbf'],
  keep: ['Under existing trees', '#5f7a3a'], path: ['Gravel drip strip', '#a8a29e'],
  vegx: ['Existing vegetable patch', '#c97b2a'], paddock: ['Paddock or pasture', '#e3e7b0'], shelter: ['Shelterbelt', '#1f4d2b'],
  riparian: ['Wetland and gully planting', '#2a7fb8'], trough: ['Stock water area', '#8fb3c9'], asis: ['Left as it is', '#bdbdbd'],
  channel: ['Stream channel', '#5ec8ff'], streamside: ['Stream-edge planting', '#237a9e'],
};
const KCOL = {fruit: '#c0392b', berry: '#8e44ad', veg: '#e67e22', herb: '#9b59b6', tree: '#1e5631', shrub: '#2e8b57', hedge: '#14532d', perennial: '#e84393', grass: '#b5a642', fern: '#2f855a', ground: '#7cb342', climber: '#6d4c41'};
const KNAME = {fruit: 'fruit tree', berry: 'berry', veg: 'vegetable', herb: 'herb', tree: 'tree', shrub: 'shrub', hedge: 'hedge', perennial: 'perennial', grass: 'grass', fern: 'fern', ground: 'groundcover', climber: 'climber'};

function matches(term, p) {
  let t = term.toLowerCase().trim(); if (!t) return false;
  const tt = t.replace(/(es|s)$/, '');
  const hay = (p.n + ' ' + p.s + ' ' + p.k + ' ' + KNAME[p.k] + (p.nat ? ' native ' + p.nat : '')).toLowerCase();
  return hay.includes(t) || (tt.length > 2 && hay.includes(tt));
}

// country -> native-plant regions used in the plant library
const REGIONS = {NZ: ['NZ'], AU: ['AU'], US: ['US'], CA: ['US'], GB: ['EU'], IE: ['EU'], FR: ['EU', 'MED'], DE: ['EU'], NL: ['EU'], BE: ['EU'], LU: ['EU'], DK: ['EU'], SE: ['EU'], NO: ['EU'], FI: ['EU'], PL: ['EU'], CZ: ['EU'], SK: ['EU'], AT: ['EU'], CH: ['EU'], HU: ['EU'], SI: ['EU', 'MED'], ES: ['MED'], PT: ['MED'], IT: ['MED', 'EU'], GR: ['MED'], HR: ['MED'], CY: ['MED'], MT: ['MED'], TR: ['MED'], MA: ['MED'], IL: ['MED']};
const regList = v => (v || '').split(',').filter(Boolean);
const isNative = (pl, ctx) => regList(pl.nat).some(r => ctx.reg.includes(r));
const isWeed = (pl, ctx) => regList(pl.inv).some(r => ctx.reg.includes(r) || r === ctx.cc);
function buildCtx(p) {
  const u = user(), s = p.site || {}, c = s.climate;
  return {
    zone: c ? c.zone : null, zoneNum: c ? c.zoneNum : null, cc: (p.cc || '').toUpperCase(), reg: REGIONS[(p.cc || '').toUpperCase()] || [],
    g: p.goals, likes: u.likes, dislikes: u.dislikes,
    ph: soilOf(p)?.phh2o ?? null, drain: drainClass(soilOf(p)).k, rain: c?.rain ?? null, warm: c?.warmMonths ?? 4,
  };
}
function scorePlant(pl, ctx, zt, sunL) {
  if (ctx.dislikes.some(d => matches(d, pl))) return null;
  const why = [], warn = [];
  let sc = 0;
  if (!pl.a && pl.z && ctx.zone != null) {
    if (ctx.zone < pl.z[0] || ctx.zone > pl.z[1] + 1) return null;
    if (ctx.zone === pl.z[0]) { sc -= 1; warn.push('At the cold edge of its range: pick a sheltered spot'); }
    else why.push('suits zone ' + ctx.zone);
  }
  if (pl.warm && ctx.warm < 3) return null;
  if (!pl.sun.includes(sunL)) return null;
  if (zt === 'rain' || zt === 'riparian' || zt === 'streamside') { if (!pl.wet) return null; sc += pl.wet * 2; why.push(pl.wet === 2 ? 'likes wet ground' : 'copes with wet spells'); }
  else if ((ctx.drain === 'slow') && pl.w === 1 && !pl.wet && !['veg', 'herb', 'market'].includes(zt)) { sc -= 2; warn.push('Dislikes heavy wet soil: plant on a mound or add grit'); }
  if (ctx.ph != null && pl.ph) {
    if (ctx.ph < pl.ph[0] - .5 || ctx.ph > pl.ph[1] + .5) { sc -= 3; warn.push(`Prefers pH ${pl.ph[0]}–${pl.ph[1]} (site about ${r1(ctx.ph)})`); }
    else sc += 1;
  }
  const g = ctx.g, gw = goalW(g);
  if (g.prod) sc += 5 * pl.p * gw.prod;
  if (zt === 'market') { sc += 2 * (pl.mv || 0); if (pl.mv >= 2) why.push('sells well'); }
  if (g.orn) sc += 2 * pl.o * gw.orn;
  if (g.low) { sc += ((3 - pl.m) * 1.5 - (pl.m === 3 ? 3 : 0)) * gw.low; if (pl.m === 1) why.push('low upkeep'); }
  if (isWeed(pl, ctx)) { if (g.nat) return null; sc -= 6; warn.push('Can spread into the wild here: check your local pest-plant list before planting'); }
  if (g.nat) {
    if (isNative(pl, ctx)) { sc += 6 * gw.nat; why.push('native here'); }
    else if (pl.nat) sc -= 3 * gw.nat; // native somewhere else
  }
  if (g.pol && pl.pol) { sc += 2 * gw.pol; why.push('feeds pollinators'); }
  if (ctx.rain != null) {
    if (ctx.rain < 700) { sc += pl.dr * 2 - (pl.w === 3 ? 2 : 0); if (pl.dr) why.push('drought tolerant'); }
    if (ctx.rain > 1400 && pl.wet) sc += 1;
  }
  if (ctx.likes.some(l => matches(l, pl))) { sc += 6; why.unshift('on your likes list'); }
  if (pl.warn) warn.push(pl.warn);
  return {pl, sc, why, warn};
}
const UZ_TYPES = {vegx: 'Existing vegetable patch', veg: 'New vegetable beds', market: 'Market garden', herb: 'Kitchen herbs', orchard: 'Fruit trees and berries', sunbed: 'Sunny beds', partbed: 'Part-shade beds', shadebed: 'Shade garden', border: 'Boundary screen planting', shelter: 'Shelterbelt', rain: 'Rain garden', riparian: 'Wetland and gully planting', paddock: 'Paddock or pasture', open: 'Open lawn or patio', asis: 'Leave as it is'};
const NOPLANT = ['open', 'path', 'paddock', 'trough', 'asis', 'channel'];
const ZKINDS = {
  herb: ['herb'], veg: ['veg'], market: ['veg'], orchard: ['fruit', 'berry'],
  sunbed: ['perennial', 'shrub', 'grass', 'ground', 'herb', 'berry'], partbed: ['perennial', 'shrub', 'fern', 'ground', 'grass', 'berry'],
  shadebed: ['fern', 'perennial', 'shrub', 'ground', 'grass'], border: ['hedge', 'shrub', 'tree', 'climber'],
  rain: ['perennial', 'grass', 'shrub', 'tree', 'fern'], keep: ['fern', 'ground', 'perennial'],
  shelter: ['tree', 'hedge', 'shrub'], streamside: ['grass', 'shrub', 'tree', 'perennial', 'fern'], riparian: ['grass', 'shrub', 'tree', 'perennial', 'fern'],
};
function pickPlants(zt, sunL, n, ctx, big, extraFilter) {
  let c = PLANTS.filter(pl => ZKINDS[zt].includes(pl.k) && (!extraFilter || extraFilter(pl)));
  if (zt === 'sunbed' && !ctx.g.orn) c = c.filter(pl => pl.p || pl.pol);
  if (zt === 'sunbed' && !ctx.g.prod) c = c.filter(pl => pl.k !== 'berry' && (pl.k !== 'herb' || pl.o));
  if (zt === 'herb') c = PLANTS.filter(pl => pl.k === 'herb' || pl.fam === 'perennial');
  if (zt === 'shelter') c = c.filter(pl => pl.h >= 2.5);
  if (!big) c = c.filter(pl => pl.h <= 8);
  if (!['veg', 'herb', 'market'].includes(zt)) c = c.filter(pl => pl.sp >= .4 || pl.k === 'ground');
  const sc = c.map(pl => scorePlant(pl, ctx, zt, sunL)).filter(Boolean).sort((a, b) => b.sc - a.sc || a.pl.n.localeCompare(b.pl.n));
  const out = [], kinds = {};
  while (out.length < n && sc.length) {
    sc.forEach(s => s.adj = s.sc - 2 * (kinds[s.pl.k] || 0));
    sc.sort((a, b) => b.adj - a.adj);
    const s = sc.shift(); out.push(s); kinds[s.pl.k] = (kinds[s.pl.k] || 0) + 1;
  }
  return out;
}

let plan = null;
function replan() {
  const p = prop(); scaleRow(p);
  L_zones.clearLayers(); L_plants.clearLayers(); L_drain.clearLayers(); $('#legend').hidden = true;
  if (!p || p.boundary.length < 3 || !p.site) { plan = null; renderSite(); renderPlan(); renderCal(); return; }
  try { plan = makePlan(p); } catch (e) { console.error(e); plan = null; flash('Plan failed: ' + e.message); }
  renderSite(); renderPlan(); drawPlan(); renderCal();
}
function renderCal() { try { window.SFCal?.render($('#calOut'), {p: prop(), plan, save}); } catch (e) { console.error('calendar', e); $('#calOut').innerHTML = '<p class="warnline">The calendar hit an error. Try Refresh data and plan.</p>'; } }

function makePlan(p) {
  const s = p.site, ctx = buildCtx(p);
  const [la0, lo0] = centroid(allPts(p)), pr = projFor(la0, lo0);
  const polys = rings(p).map(r => r.map(v => pr.f(...v))), poly = polys[0];
  const inside = (x, y) => polys.some(q => pip(x, y, q));
  const A = polys.reduce((t, q) => t + area(q), 0), bb = bbox(polys.flat());
  // outer edges only: drop edges shared between parcels of the same property
  const segs = [];
  polys.forEach((q, qi) => q.forEach((a, i) => {
    const b = q[(i + 1) % q.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    for (let t = 0; t < n; t++) {
      const p0 = [a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n], p1 = [a[0] + (b[0] - a[0]) * (t + 1) / n, a[1] + (b[1] - a[1]) * (t + 1) / n];
      if (!polys.some((o, oi) => oi !== qi && edgeD((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, o) < 1.5)) segs.push([p0, p1]);
    }
  }));
  const outerD = (x, y) => segs.reduce((m, [a, b]) => Math.min(m, segD(x, y, a, b)), Infinity);
  const uz = (p.uzones || []).map(z => ({type: z.type, pts: z.pts.map(v => pr.f(...v))}));
  const troughs = (p.troughs || []).map(t => pr.f(t.lat, t.lon));
  const strs = [...(p.streams || []).map(t => ({...t, own: 1})), ...(s.osm?.streams || [])].map(t => ({w: t.w || 1, pts: t.pts.map(v => pr.f(...v))}));
  const strD = (x, y) => { let m = Infinity, w = 1; for (const t of strs) for (let i = 0; i < t.pts.length - 1; i++) { const d = segD(x, y, t.pts[i], t.pts[i + 1]); if (d < m) { m = d; w = t.w; } } return {d: m, w}; };
  const CS = clamp(Math.sqrt(A / 1400), 1.2, 12), homeR = 35;
  const south = la0 < 0;
  // obstacles
  const blds = [...(s.osm?.blds || []), ...p.blds.map(b => ({...b, hs: 'you'}))].map(b => { const pts = b.pts.map(v => pr.f(...v)); return {pts, bb: bbox(pts), h: b.h, hs: b.hs}; })
    .filter(b => b.bb[2] > bb[0] - 40 && b.bb[0] < bb[2] + 40 && b.bb[3] > bb[1] - 40 && b.bb[1] < bb[3] + 40);
  const trees = [...(s.osm?.trees || []), ...p.trees].map(t => { const [x, y] = pr.f(t.lat, t.lon); return {x, y, h: t.h, r: t.r}; })
    .filter(t => t.x > bb[0] - 40 && t.x < bb[2] + 40 && t.y > bb[1] - 40 && t.y < bb[3] + 40);
  const woods = (s.osm?.woods || []).map(w => ({pts: w.pts.map(v => pr.f(...v)), h: w.h}));
  woods.forEach(w => w.bb = bbox(w.pts));
  const wets = p.wets.map(w => pr.f(w.lat, w.lon));
  const maxH = Math.max(6, ...blds.map(b => b.h), ...trees.map(t => t.h), ...woods.map(w => w.h));
  // elevation interpolation
  const E = s.elev; let elevAt = null;
  if (E && E.e && E.e.length === E.n * E.n) {
    const ep = projFor(E.la0, E.lo0);
    elevAt = (x, y) => {
      const [la, lo] = pr.b(x, y), [ex, ey] = ep.f(la, lo);
      const fx = clamp((ex + E.span) / (2 * E.span) * (E.n - 1), 0, E.n - 1.001), fy = clamp((ey + E.span) / (2 * E.span) * (E.n - 1), 0, E.n - 1.001);
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, g = (a, b) => E.e[b * E.n + a];
      return g(i, j) * (1 - u) * (1 - v) + g(i + 1, j) * u * (1 - v) + g(i, j + 1) * (1 - u) * v + g(i + 1, j + 1) * u * v;
    };
  }
  // grid cells
  // grid: on large properties, fine cells near buildings and drawn garden zones, coarse cells elsewhere
  const bdAt = (x, y) => blds.length ? Math.min(...blds.map(b => pip(x, y, b.pts) ? 0 : edgeD(x, y, b.pts))) : Infinity;
  const homeBlds = blds.filter(b => inside(...centroid(b.pts))).length;
  let k = 1;
  if (A > 5000) k = Math.max(1, Math.ceil(CS / clamp(Math.sqrt(Math.min(A, Math.max(1, homeBlds) * Math.PI * 45 ** 2) / 1400), 1.2, 4)));
  const cs = CS / k;
  const fineHere = (x, y) => k === 1 || bdAt(x, y) <= homeR + CS || uz.some(z => !['paddock', 'asis'].includes(z.type) && (pip(x, y, z.pts) || edgeD(x, y, z.pts) < CS));
  const cells = [];
  const addCell = (x, y, sz, f) => { if (inside(x, y) && !blds.some(b => pip(x, y, b.pts))) cells.push({x, y, s: sz, a: sz * sz, f}); };
  for (let y = bb[1] + CS / 2; y < bb[3] + CS / 2; y += CS) for (let x = bb[0] + CS / 2; x < bb[2] + CS / 2; x += CS) {
    if (fineHere(x, y)) { for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) addCell(x - CS / 2 + cs * (i + .5), y - CS / 2 + cs * (j + .5), cs, 1); }
    else addCell(x, y, CS, 0);
  }
  if (!cells.length) throw new Error('boundary too small');
  // terrain plane
  let gx = 0, gy = 0, emin = 0, emax = 0;
  if (elevAt) {
    cells.forEach(c => c.e = elevAt(c.x, c.y));
    const h = Math.max(4, (bb[2] - bb[0]) / 2, (bb[3] - bb[1]) / 2), [cx, cy] = centroid(poly);
    gx = (elevAt(cx + h, cy) - elevAt(cx - h, cy)) / (2 * h); gy = (elevAt(cx, cy + h) - elevAt(cx, cy - h)) / (2 * h);
    emin = Math.min(...cells.map(c => c.e)); emax = Math.max(...cells.map(c => c.e));
  } else cells.forEach(c => c.e = 0);
  const slope = Math.hypot(gx, gy), fall = emax - emin;
  const eqDir = south ? 1 : -1; // +y is north
  const downDeg = (Math.atan2(-gx, -gy) / RAD + 360) % 360;
  const aspectBoost = slope ? (-gy / slope) * eqDir * Math.min(slope, .35) : 0; // >0 faces the equator
  // sun
  const decW = south ? 23.44 : -23.44;
  const posE = sunPositions(la0, 0), posW = sunPositions(la0, decW);
  const step = Math.max(.8, cs * .6);
  const shaded = (x, y, sp) => {
    const lim = Math.min(80, maxH / sp.tan);
    for (let d = step; d <= lim; d += step) {
      const qx = x + sp.dx * d, qy = y + sp.dy * d, hh = d * sp.tan;
      for (const t of trees) if (t.h > hh && (qx - t.x) ** 2 + (qy - t.y) ** 2 < t.r * t.r) return true;
      for (const b of blds) if (b.h > hh && qx >= b.bb[0] && qx <= b.bb[2] && qy >= b.bb[1] && qy <= b.bb[3] && pip(qx, qy, b.pts)) return true;
      for (const w of woods) if (w.h > hh && qx >= w.bb[0] && qx <= w.bb[2] && qy >= w.bb[1] && qy <= w.bb[3] && pip(qx, qy, w.pts)) return true;
    }
    return false;
  };
  const obD = (x, y) => Math.min(Infinity, ...blds.concat(woods).map(o => Math.hypot(Math.max(o.bb[0] - x, 0, x - o.bb[2]), Math.max(o.bb[1] - y, 0, y - o.bb[3]))), ...trees.map(t => Math.hypot(t.x - x, t.y - y) - t.r));
  const lit = (c, od, sp) => od > Math.min(80, maxH / sp.tan) || !shaded(c.x, c.y, sp);
  for (const c of cells) {
    const od = obD(c.x, c.y);
    c.sun = posE.filter(sp => lit(c, od, sp)).length * .5 * (1 + aspectBoost);
    c.sunW = posW.filter(sp => lit(c, od, sp)).length * .5 * (1 + aspectBoost);
    c.sl = c.sun >= 6 ? 'F' : c.sun >= 3 ? 'P' : 'S';
    c.edge = outerD(c.x, c.y);
    c.bd = bdAt(c.x, c.y);
    c.tree = trees.some(t => (c.x - t.x) ** 2 + (c.y - t.y) ** 2 < t.r * t.r) || woods.some(w => pip(c.x, c.y, w.pts));
    const rel = fall > .05 ? (c.e - emin) / fall : .5;
    c.wet = (fall >= .4 ? (1 - rel) ** 2 : .25) + (ctx.drain === 'slow' ? .25 : ctx.drain === 'modslow' ? .12 : 0);
    if (wets.some(([wx, wy]) => Math.hypot(c.x - wx, c.y - wy) < Math.max(3, cs * 1.5))) c.wet = 1.2;
  }
  // neighbours for growing contiguous areas
  const key = c => Math.floor((c.x - bb[0]) / cs) + ':' + Math.floor((c.y - bb[1]) / cs);
  const idx = new Map(cells.filter(c => c.f).map(c => [key(c), c]));
  const nb = c => { const i = Math.floor((c.x - bb[0]) / cs), j = Math.floor((c.y - bb[1]) / cs); return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => idx.get((i + a) + ':' + (j + b))).filter(Boolean); };
  const sumA = cc => cc.reduce((t, c) => t + c.a, 0);
  const grow = (seed, ok, maxA, z) => {
    if (!seed) return 0; const q = [seed]; let got = 0; const seen = new Set([seed]);
    while (q.length && got < maxA) {
      const c = q.shift(); if (c.zone || !c.f || !ok(c)) continue;
      c.zone = z; got += c.a;
      for (const m of nb(c)) if (!seen.has(m)) { seen.add(m); q.push(m); }
    }
    return got;
  };
  // like grow, but over fine and coarse cells together (for a market garden out on a big block)
  const growAny = (seed, ok, maxA, z) => {
    if (!seed) return 0; const q = [seed]; let got = 0; const seen = new Set([seed]);
    while (q.length && got < maxA) {
      const c = q.shift(); if (c.zone || !ok(c)) continue;
      c.zone = z; got += c.a;
      for (const m of cells) if (!seen.has(m) && !m.zone) { const g = (c.s + m.s) / 2 + .01, dx = Math.abs(m.x - c.x), dy = Math.abs(m.y - c.y); if (dx <= g && dy <= g && Math.min(dx, dy) < g - Math.min(c.s, m.s) / 2) { seen.add(m); q.push(m); } }
      q.sort((u, v) => Math.hypot(u.x - seed.x, u.y - seed.y) - Math.hypot(v.x - seed.x, v.y - seed.y)); // keep the block compact
    }
    return got;
  };
  const free = () => cells.filter(c => !c.zone);
  // fixed zones
  const roof = blds.filter(b => inside(...centroid(b.pts))).reduce((t, b) => t + area(b.pts), 0);
  // zones you drew win over everything else
  cells.forEach(c => { const z = uz.slice().reverse().find(z => pip(c.x, c.y, z.pts)); if (z) { c.zone = z.type; c.uz = 1; } });
  const userHas = t => uz.some(z => z.type === t);
  cells.forEach(c => { if (c.zone) return; if (c.tree) c.zone = 'keep'; else if (c.bd < Math.max(.6, cs * .5)) c.zone = 'path'; });
  // streams: channel, then a planted buffer (wider on large properties)
  const buf = A > 5000 ? 10 : 3;
  let streamA = 0;
  if (strs.length) cells.forEach(c => { if (c.zone) return; const {d, w} = strD(c.x, c.y); c.sd = d; if (d <= w / 2) c.zone = 'channel'; else if (d <= w / 2 + buf) { c.zone = 'streamside'; streamA += c.a; } });
  cells.forEach(c => { if (!c.zone && troughs.some(([tx, ty]) => Math.hypot(c.x - tx, c.y - ty) < Math.max(6, cs * .8))) c.zone = 'trough'; });
  // large properties: garden near the house, the rest stays productive land
  const large = A > 5000;
  let riparianNote = '';
  // market garden: a block of beds on the best sunny, free-draining ground, before paddocks take the rest
  const gm = p.goals, market = gm.prod && gm.scale === 'market' && A >= MARKET_MIN && !userHas('market');
  let marketA = 0;
  if (market) {
    const target = clamp(A * (large ? .08 : .25), 300, 4000);
    const okM = c => c.sl === 'F' && c.wet < .65 && c.edge >= 2 && c.bd >= 4 && !c.tree;
    const cand = free().filter(c => okM(c) && c.edge >= 4).sort((u, v) => (v.sun - u.sun) || (u.wet - v.wet) || (u.bd - v.bd));
    // prefer ground within easy reach of the buildings (water, tools, washing station)
    const seed = cand.find(c => c.bd > 8 && c.bd < 60) || cand[0];
    marketA = growAny(seed, okM, target, 'market');
  }
  if (large) {
    // wettest low ground, capped at 10% of the property
    if (fall >= 1) { let got = 0; for (const c of free().filter(c => c.bd > homeR && c.wet >= .8).sort((a, b) => a.e - b.e)) { if (got > A * .1) break; c.zone = 'riparian'; got += c.a; riparianNote = 1; } }
    free().forEach(c => {
      if (c.bd <= homeR) return;
      c.zone = c.edge < Math.max(5, cs * .9) ? 'shelter' : 'paddock';
    });
  }
  const Ag = Math.max(sumA(free()), 1);
  // rain garden
  let rainA = 0, rainNote = '';
  const rainTarget = clamp((roof || Ag * .15) * (ctx.drain === 'slow' ? .2 : .1), 4, Math.max(6, Ag * .08));
  const rainCand = userHas('rain') ? [] : free().filter(c => c.bd >= 3 && c.edge >= 1);
  const strongWet = rainCand.filter(c => c.wet >= .75).sort((a, b) => b.wet - a.wet || a.e - b.e);
  if (strongWet.length) { rainA = grow(strongWet[0], c => c.bd >= 3 && c.wet >= .45, rainTarget, 'rain'); rainNote = p.wets.length ? 'placed at the wet spot you marked' : 'placed at the lowest part of the site, where runoff collects'; }
  else if ((ctx.drain === 'slow' || fall >= .4) && rainCand.length) {
    const low = rainCand.sort((a, b) => a.e - b.e || b.bd - a.bd)[0];
    rainA = grow(low, c => c.bd >= 3, rainTarget, 'rain'); rainNote = 'placed at the lowest point the elevation model shows (a guess on a flat site: move it to where water actually sits)';
  }
  // productive zones
  const g = p.goals;
  const sunFree = () => free().filter(c => c.sl === 'F' && c.edge >= 1);
  if (g.prod && !userHas('herb')) {
    const herbSeed = free().filter(c => c.sl !== 'S' && c.bd < 4).sort((a, b) => b.sun - a.sun)[0];
    grow(herbSeed, c => c.sl !== 'S' && c.bd < 5, clamp(Ag * .03, 3, 10), 'herb');
  }
  if (g.prod) {
    // kitchen garden: enough beds to keep a household in seasonal vegetables (about 20 m² for low upkeep, 40 m² otherwise)
    const kTarget = g.low ? 20 : 40;
    const sf = sunFree(), vegMax = userHas('veg') || userHas('vegx') || marketA ? 0 : clamp(Math.min(kTarget, Ag * .15), 6, kTarget);
    const vegSeed = sf.filter(c => c.bd < 15).sort((a, b) => b.sun - a.sun || a.bd - b.bd)[0] || sf[0];
    grow(vegSeed, c => c.sl === 'F' && c.edge >= 1, vegMax, 'veg');
    const of = sunFree().concat(free().filter(c => c.sl === 'P' && c.sun > 4.5)).filter(c => c.edge >= 1.5 && c.bd >= 3).sort((a, b) => b.bd - a.bd);
    if (!userHas('orchard')) grow(of[0], c => (c.sl === 'F' || c.sun > 4.5) && c.edge >= 1.5 && c.bd >= 3, clamp(Ag * .18, 10, 200), 'orchard');
  }
  // border, open space, beds
  free().forEach(c => { if (c.edge < Math.max(1.2, cs * .8) && A > 120) c.zone = 'border'; });
  const openShare = g.low ? .3 : .2;
  const op = free().filter(c => c.sl !== 'S').sort((a, b) => a.bd - b.bd || b.sun - a.sun);
  if (!userHas('open')) grow(op[Math.floor(op.length * .15)] || op[0], c => c.sl !== 'S', large ? Ag * .55 : Math.min(Ag * openShare, 400), 'open');
  if (large) free().forEach(c => { if (c.bd > 15) c.zone = 'open'; }); // keep beds close to the house on big properties
  free().forEach(c => c.zone = c.sl === 'F' ? 'sunbed' : c.sl === 'P' ? 'partbed' : 'shadebed');
  // fold slivers of special zones (too small to build) back into ordinary beds
  for (const zz of ['veg', 'herb', 'orchard', 'rain', 'open', 'market']) {
    const zc = cells.filter(c => c.zone === zz);
    if (zc.length && sumA(zc) < 4 && !zc.some(c => c.uz)) zc.forEach(c => c.zone = c.sl === 'F' ? 'sunbed' : c.sl === 'P' ? 'partbed' : 'shadebed');
  }
  if (!cells.some(c => c.zone === 'rain')) { rainA = 0; }
  // pick plants per zone and place them
  const big = A > 2500;
  if (userHas('rain') && !rainA) { rainA = sumA(cells.filter(c => c.zone === 'rain')); rainNote = 'where you drew it'; }
  const zoneInfo = {};
  for (const c of cells) { const z = zoneInfo[c.zone] ||= {z: c.zone, cells: [], sl: {F: 0, P: 0, S: 0}}; z.cells.push(c); z.sl[c.sl]++; }
  const placed = [];
  for (const z of Object.values(zoneInfo)) {
    z.area = sumA(z.cells);
    z.sunL = ['F', 'P', 'S'].sort((a, b) => z.sl[b] - z.sl[a])[0];
    z.sunAvg = z.cells.reduce((t, c) => t + c.sun, 0) / z.cells.length;
    if (NOPLANT.includes(z.z)) continue;
    const order = z.cells.slice().sort((a, b) => Math.round(a.y / cs) - Math.round(b.y / cs) || (Math.round(a.y / cs) % 2 ? b.x - a.x : a.x - b.x));
    if (z.z === 'veg' || z.z === 'vegx' || z.z === 'market') {
      const fam = ['leafy', 'fruiting', 'root', 'legume'];
      const axisX = (bbox(z.cells.map(c => [c.x, c.y]))[2] - bbox(z.cells.map(c => [c.x, c.y]))[0]) >= (bbox(z.cells.map(c => [c.x, c.y]))[3] - bbox(z.cells.map(c => [c.x, c.y]))[1]);
      const srt = z.cells.slice().sort((a, b) => axisX ? a.x - b.x : a.y - b.y);
      const nb4 = Math.min(4, Math.max(1, Math.floor(srt.length / 2)));
      z.beds = [];
      for (let k = 0; k < nb4; k++) {
        const part = srt.slice(Math.floor(k * srt.length / nb4), Math.floor((k + 1) * srt.length / nb4));
        const crops = pickPlants(z.z === 'market' ? 'market' : 'veg', 'F', z.z === 'market' ? 4 : 3, ctx, big, pl => pl.fam === fam[k]);
        z.beds.push({fam: fam[k], crops, area: sumA(part)});
        part.forEach((c, i) => { const cr = crops[i % Math.max(1, crops.length)]; if (cr) placed.push({c, s: cr, z: z.z, patch: Math.max(1, Math.round(c.a / (cr.pl.sp ** 2)))}); });
      }
      z.picks = z.beds.flatMap(b => b.crops);
      continue;
    }
    const n = z.z === 'border' ? (A > 600 ? 3 : 2) : clamp(Math.round(z.area / 15) + 1, 2, 6);
    z.picks = pickPlants(z.z, z.sunL, n, ctx, big || ['shelter', 'riparian', 'streamside'].includes(z.z));
    if (z.z === 'border') z.picks.sort((a, b) => (b.pl.k === 'hedge') - (a.pl.k === 'hedge'));
    if (!z.picks.length) continue;
    const zp = [];
    const fits = (c, s) => { const sp = Math.max(s.pl.sp, c.s * .9); return zp.every(o => Math.hypot(o.c.x - c.x, o.c.y - c.y) >= (sp + Math.max(o.s.pl.sp, o.c.s * .9)) / 2 * .9); };
    const put = (c, s) => { const o = {c, s, z: z.z, patch: s.pl.sp < c.s * .9 ? Math.max(1, Math.round(c.a / (s.pl.sp ** 2))) : 1}; zp.push(o); placed.push(o); };
    const seq = z.z === 'border' ? z.cells.slice().sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x)) : order;
    // pass 1: large plants (trees, big shrubs) on a spaced grid, using at most half the zone
    const bigP = z.picks.filter(s => s.pl.sp > cs * 1.5 && s.pl.k !== 'hedge'), smallP = z.picks.filter(s => !bigP.includes(s));
    if (bigP.length) {
      let bi = 0, used = 0; const cap = z.area * (smallP.length ? (z.z === 'orchard' ? .75 : .5) : 1);
      for (const c of seq) { const s = bigP[bi]; if (used + s.pl.sp ** 2 > cap) break; if (fits(c, s)) { put(c, s); used += s.pl.sp ** 2; bi = (bi + 1) % bigP.length; } }
    }
    // pass 2: fill the rest in drifts
    const drift = pl => pl.k === 'hedge' ? 6 : pl.sp >= 1.2 ? 2 : 4;
    let pi = 0, cnt = 0, used2 = 0; const cap2 = z.z === 'orchard' ? z.area * .1 : Infinity;
    if (smallP.length) for (const c of seq) {
      if (used2 > cap2) break;
      for (let tries = 0; tries < smallP.length; tries++) {
        const s = smallP[pi];
        if (fits(c, s)) { put(c, s); used2 += s.pl.sp < c.s * .9 ? c.a : s.pl.sp ** 2; if (++cnt >= drift(s.pl) && smallP.length > 1) { pi = (pi + 1) % smallP.length; cnt = 0; } break; }
        pi = (pi + 1) % smallP.length; cnt = 0;
      }
    }
  }
  for (const z of Object.values(zoneInfo)) if (z.picks) z.picks.forEach(s => s.count = placed.filter(o => o.s === s && o.z === z.z).reduce((t, o) => t + o.patch, 0));
  // drainage features
  const drains = [];
  if (fall >= .4 && slope > 0) {
    const ux = -gx / slope, uy = -gy / slope; // downhill
    cells.forEach((c, i) => { if (i % Math.max(1, Math.round(cells.length / 40)) === 0) drains.push({t: 'arrow', a: [c.x, c.y], b: [c.x + ux * c.s * 1.6, c.y + uy * c.s * 1.6]}); });
    const mainB = blds.filter(b => inside(...centroid(b.pts))).sort((a, b) => area(b.pts) - area(a.pts))[0];
    if (mainB && fall >= .8) {
      const [bx, by] = centroid(mainB.pts), half = Math.max(mainB.bb[2] - mainB.bb[0], mainB.bb[3] - mainB.bb[1]) / 2;
      const ox = bx - ux * (half + 3), oy = by - uy * (half + 3), line = [];
      for (let t = -60; t <= 60; t += .5) { const x = ox - uy * t, y = oy + ux * t; if (inside(x, y) && !blds.some(b => pip(x, y, b.pts))) line.push([x, y]); }
      if (line.length > 4) drains.push({t: 'swale', pts: line});
    }
  }
  const rainCells = cells.filter(c => c.zone === 'rain');
  if (rainCells.length && blds.length) {
    const [rx, ry] = centroid(rainCells.map(c => [c.x, c.y]));
    let best = null;
    blds.filter(b => inside(...centroid(b.pts))).forEach(b => b.pts.forEach(v => { const d = Math.hypot(v[0] - rx, v[1] - ry); if (!best || d < best.d) best = {d, v}; }));
    if (best) drains.push({t: 'pipe', a: best.v, b: [rx, ry], d: best.d});
  }
  const planted = Object.values(zoneInfo).filter(z => !NOPLANT.includes(z.z)).reduce((t, z) => t + z.area, 0);
  return {marketA, streamCount: strs.length, streamOwn: (p.streams || []).length, large, homeR, CS, pr, poly, cs, cells, zoneInfo, placed, drains, A, roof, fall, slope, downDeg, south, rainA, rainNote, planted, ctx,
    sunAvg: cells.reduce((t, c) => t + c.sun, 0) / cells.length, sunWAvg: cells.reduce((t, c) => t + c.sunW, 0) / cells.length,
    fullShare: cells.filter(c => c.sl === 'F').length / cells.length, bldCount: blds.length, bldAssumed: blds.filter(b => b.hs === 'assumed').length, treeCount: trees.length};
}

/* ---------- drawing the plan ---------- */
function drawPlan() {
  if (!plan) return;
  const {pr, cs, cells, zoneInfo, placed, drains} = plan;
  for (const z of Object.values(zoneInfo)) {
    const col = ZONES[z.z][1];
    const rings = z.cells.map(c => { const h = c.s / 2; return [[pr.b(c.x - h, c.y - h), pr.b(c.x + h, c.y - h), pr.b(c.x + h, c.y + h), pr.b(c.x - h, c.y + h)]]; });
    L.polygon(rings, {stroke: false, fillColor: col, fillOpacity: z.z === 'open' ? .25 : .42, interactive: false}).addTo(L_zones);
    if (z.area >= Math.max(8, plan.A * .06)) {
      const [mx, my] = centroid(z.cells.map(c => [c.x, c.y]));
      const best = z.cells.reduce((b, c) => (c.x - mx) ** 2 + (c.y - my) ** 2 < (b.x - mx) ** 2 + (b.y - my) ** 2 ? c : b);
      L.tooltip({permanent: true, direction: 'center', className: 'zlabel', interactive: false}).setLatLng(pr.b(best.x, best.y)).setContent(esc(ZONES[z.z][0])).addTo(L_zones);
    }
  }
  for (const o of placed) {
    const pl = o.s.pl, rad = Math.max(.35, Math.min(pl.sp, o.c.s * 1.6) / 2);
    L.circle(pr.b(o.c.x, o.c.y), {radius: rad, color: '#fff', weight: 1, fillColor: KCOL[pl.k] || '#333', fillOpacity: .85})
      .bindTooltip(esc(pl.n) + (o.patch > 1 ? ` (patch of about ${o.patch})` : ''))
      .bindPopup(`<b>${esc(pl.n)}</b><br><i>${esc(pl.s)}</i><br>${esc(KNAME[pl.k])}, about ${pl.h} m tall, ${pl.sp} m apart<br>${esc(o.s.why.join(', '))}${o.s.warn.length ? '<br><span style="color:#9a3b14">' + esc(o.s.warn.join('. ')) + '</span>' : ''}`)
      .addTo(L_plants);
  }
  for (const d of drains) {
    if (d.t === 'arrow') {
      const a = pr.b(...d.a), b = pr.b(...d.b);
      const [ax, ay] = d.a, [bx, by] = d.b, ux = (bx - ax) / 3, uy = (by - ay) / 3;
      const w1 = pr.b(bx - ux + uy * .6, by - uy - ux * .6), w2 = pr.b(bx - ux - uy * .6, by - uy + ux * .6);
      L.polyline([[a, b], [w1, b, w2]], {color: '#9fd8ff', weight: 2, opacity: .9, interactive: false}).addTo(L_drain);
    } else if (d.t === 'swale') {
      L.polyline(d.pts.map(v => pr.b(...v)), {color: '#1b6fc2', weight: 5, dashArray: '10 6'}).bindTooltip('Swale or cut-off drain: catches runoff before it reaches the house', {sticky: true}).addTo(L_drain);
    } else if (d.t === 'pipe') {
      L.polyline([pr.b(...d.a), pr.b(...d.b)], {color: '#1b6fc2', weight: 3, dashArray: '2 6'}).bindTooltip('Downpipe overflow to rain garden', {sticky: true}).addTo(L_drain);
    }
  }
  const present = Object.keys(zoneInfo);
  $('#legend').innerHTML = present.map(z => `<div><i style="background:${ZONES[z][1]}"></i>${esc(ZONES[z][0])}</div>`).join('') +
    (drains.length ? '<div><i style="background:#1b6fc2"></i>Drainage feature or water flow</div>' : '');
  $('#legend').hidden = false;
}

/* ---------- site data panel ---------- */
const doyLabel = d => { if (d == null) return null; const dt = new Date(Date.UTC(2021, 0, 1) + d * 864e5); return dt.getUTCDate() + ' ' + MON[dt.getUTCMonth()]; };
const wcode = c => c === 0 ? 'Clear' : c <= 3 ? 'Partly cloudy' : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Thunderstorm';
function renderSite() {
  const p = prop(), el = $('#siteOut');
  if (!p?.site) { el.innerHTML = '<p class="empty">Analyse a property to see its climate, soil, topography and sun.</p>'; return; }
  const s = p.site, c = s.climate, f = s.fc, so = soilOf(p), pl = plan;
  let h = `<h2>${esc(p.name)}</h2><p class="src">Data fetched ${new Date(s.at).toLocaleString()}</p>`;
  if (c) {
    const zc = c.zone + c.zsub;
    h += `<h3>Climate</h3><div class="kpis">
      <div class="kpi"><b>Zone ${zc}</b><span>USDA hardiness, from an average coldest night of ${r1(c.extMin)} °C (${Math.round(c.extMin * 9 / 5 + 32)} °F)</span></div>
      <div class="kpi"><b>${fmt(c.rain)} mm</b><span>average rain a year</span></div>
      <div class="kpi"><b>${r1(c.frostDays)}</b><span>air frosts a year (${c.frostYears} of ${c.nYears} years had one)</span></div>
      <div class="kpi"><b>${r1(c.hotDays)}</b><span>days a year above 30 °C</span></div></div>`;
    if (c.lastSpring != null || c.firstAut != null) h += `<p>Typical last spring frost <b>${doyLabel(c.lastSpring) || 'none'}</b>, first autumn frost <b>${doyLabel(c.firstAut) || 'none'}</b> (median air frost, 0 °C at 2 m; ground frost can come a few weeks either side).</p>`;
    else h += `<p>No air frosts recorded in 10 years. Light ground frosts are still possible in cold hollows.</p>`;
    const lo = Math.min(...c.months.map(m => m.mn)), hi = Math.max(...c.months.map(m => m.mx)), pm = Math.max(...c.months.map(m => m.p));
    h += `<p class="src">Monthly average low to high, and rain</p><div class="months">` + c.months.map((m, i) => `<span>${MON[i]}</span><div><div class="track"><i style="left:${(m.mn - lo) / (hi - lo) * 100}%;width:${(m.mx - m.mn) / (hi - lo) * 100}%"></i></div><div class="rain" style="width:${m.p / pm * 100}%;margin-top:3px"></div></div><span>${Math.round(m.mn)}–${Math.round(m.mx)}°<br>${Math.round(m.p)} mm</span>`).join('') + '</div>';
    h += `<p class="src">Open-Meteo historical weather (ERA5 reanalysis, about 10–25 km grid), daily values 2015–2024. Zone uses the USDA method, so it applies anywhere, not only the US.</p>`;
  }
  if (f) {
    const d = f.daily;
    h += `<h3>Right now</h3><div class="kpis">
      <div class="kpi"><b>${r1(f.cur.temperature_2m)} °C</b><span>${wcode(f.cur.weather_code)}, humidity ${f.cur.relative_humidity_2m}%</span></div>
      <div class="kpi"><b>${f.soilT != null ? r1(f.soilT) + ' °C' : 'n/a'}</b><span>soil at 6 cm${f.soilM != null ? ', moisture ' + Math.round(f.soilM * 100) + '%' : ''}</span></div></div>
      <div class="days">` + d.time.map((t, i) => `<div>${new Date(t + 'T12:00').toLocaleDateString('en', {weekday: 'short'})}<b>${Math.round(d.temperature_2m_max[i])}°</b>${Math.round(d.temperature_2m_min[i])}°<br>${r1(d.precipitation_sum[i])} mm</div>`).join('') + `</div>
      <p class="src">Open-Meteo forecast, updated ${new Date(f.at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}. Soil values are modelled, not measured.</p>`;
  }
  const tx = texture(so), dc = drainClass(so);
  h += `<h3>Soil</h3>`;
  if (so) h += `<div class="kpis"><div class="kpi"><b>${esc(tx)}</b><span>${Math.round(so.clay)}% clay, ${Math.round(so.sand)}% sand, ${Math.round(so.silt)}% silt</span></div>
      <div class="kpi"><b>pH ${r1(so.phh2o)}</b><span>${so.phh2o < 5.5 ? 'acidic' : so.phh2o > 7.5 ? 'alkaline' : so.phh2o < 6.5 ? 'slightly acidic' : 'neutral'}; organic carbon ${Math.round(so.soc)} g/kg</span></div></div>
      <p>${esc(dc.t)}.</p><p class="src">${so.user ? 'Includes your own soil entries from the Property tab. ' : ''}ISRIC SoilGrids 250 m model, 5–15 cm depth${so.dist > .4 ? `, from the nearest mapped land about ${r1(so.dist)} km away because SoilGrids leaves out built-up areas. Treat it as a rough regional guide` : ''}. Town sections are often cut, filled or topsoiled, so a cheap pH test and a spade-depth look will beat this.</p>`;
  else h += `<p class="note guess">No soil model data for this point, so the plan assumes a moderate loam with pH about 6.5. Set your soil on the Property tab.${p.cc === 'nz' ? ' In New Zealand, <a href="https://smap.landcareresearch.co.nz/" target="_blank" rel="noopener">S-map Online</a> shows your mapped soil type and drainage for free.' : ''}</p>`;
  if (pl) {
    const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(pl.downDeg / 45) % 8];
    h += `<h3>Topography</h3><div class="kpis"><div class="kpi"><b>${r1(pl.slope * 100)}%</b><span>average slope${pl.slope > .01 ? ', falling to the ' + dir : ''}</span></div>
      <div class="kpi"><b>${r1(pl.fall)} m</b><span>fall across the property</span></div></div>
      <p class="src">Copernicus 90 m elevation model via Open-Meteo, interpolated. It shows the general lie of the land, not banks, retaining walls or small hollows.</p>`;
    h += `<h3>Sun</h3><div class="kpis"><div class="kpi"><b>${r1(pl.sunAvg)} h</b><span>average direct sun at the equinox</span></div>
      <div class="kpi"><b>${r1(pl.sunWAvg)} h</b><span>midwinter average</span></div>
      <div class="kpi"><b>${Math.round(pl.fullShare * 100)}%</b><span>of the garden gets 6 h or more</span></div>
      <div class="kpi"><b>${pl.bldCount} / ${pl.treeCount}</b><span>buildings / trees casting shade</span></div></div>
      <p class="src">Calculated from the sun's path at this latitude and the shadows of mapped buildings and trees${pl.bldAssumed ? ` (${pl.bldAssumed} building heights assumed at 3–5.5 m)` : ''}. Fences, hedges and unmapped trees aren't included unless you add them.</p>`;
    h += `<h3>Area</h3><p>${fmt(pl.A)} m² inside the boundary, ${fmt(pl.roof)} m² of it under roofs.</p>`;
  }
  el.innerHTML = h;
}

/* ---------- plan panel ---------- */
function planText() {
  const p = prop(); if (!plan) return '';
  const L = [`SiteFlora plan: ${p.name}`, p.address, ''];
  for (const z of Object.values(plan.zoneInfo)) {
    L.push(`${ZONES[z.z][0]} (${Math.round(z.area)} m²)`);
    (z.picks || []).forEach(s => L.push(`  - ${s.pl.n} (${s.pl.s})${s.count ? ' x' + s.count : ''}`));
  }
  return L.join('\n');
}
function renderPlan() {
  const p = prop(), el = $('#planOut');
  if (!plan) { el.innerHTML = '<p class="empty">Your planting plan appears here after analysis.</p>'; return; }
  const c = p.site.climate, so = soilOf(p), f = p.site.fc, g = p.goals, dc = drainClass(so);
  const zs = Object.values(plan.zoneInfo).sort((a, b) => b.area - a.area);
  const goalTxt = goalOrder(g).filter(k => g[k]).map(k => Object.fromEntries(GOALS)[k].toLowerCase()).join(', then ') || 'no goals set';
  let h = `<h2>${zs.length} zones across ${fmt(plan.A)} m²</h2><p class="note">Planned for ${esc(goalTxt)}${c ? ', hardiness zone ' + c.zone + c.zsub : ''}. Tap a plant on the map for details.</p>`;
  if (p.bsrc === 'draft') h += `<p class="warnline">The boundary is still a draft box, so zone positions are illustrative. Fix the boundary on the Property tab first.</p>`;
  h += zs.map(z => `<div class="row" style="gap:6px;font-size:14px"><span style="width:9.5em">${esc(ZONES[z.z][0])}</span><div style="flex:1;background:var(--soft);border-radius:4px;height:12px"><div style="width:${z.area / zs[0].area * 100}%;background:${ZONES[z.z][1]};height:12px;border-radius:4px"></div></div><span style="width:4em;text-align:right">${Math.round(z.area)} m²</span></div>`).join('');
  const sunTxt = {F: 'full sun', P: 'part shade', S: 'shade'};
  const zDesc = {
    veg: 'A kitchen garden on the sunniest open ground near the house, sized to keep a household in seasonal vegetables all year. It is split into four rotation beds. Move each family one bed along every year to break pest and disease cycles.' + (dc.k === 'slow' ? ' Build raised beds 30 cm or more deep: the soil here drains slowly.' : ''),
    market: 'Your market garden: the sunniest, best-drained open ground within reach of the buildings, laid out as standard 75 cm beds with 45 cm paths. It is split into four rotation blocks, one per crop family. Move each family one block along every year.' + (dc.k === 'slow' ? ' The soil drains slowly: form the beds into raised ridges 20–30 cm high before the first planting.' : ''),
    herb: 'Close to the kitchen door for picking while you cook.',
    orchard: 'Sunny ground away from the house, so roots stay clear of foundations and drains.',
    sunbed: 'Main planting beds in full sun.', partbed: 'Beds with 3 to 6 hours of direct sun.', shadebed: 'Less than 3 hours of sun: foliage plants and ferns.',
    border: 'A planted edge for privacy, shelter and habitat. Keep hedges trimmed below your local fence-height rules.',
    rain: 'A shallow dip (15–30 cm deep) filled with free-draining mix that holds roof and surface runoff and lets it soak away, ' + esc(plan.rainNote) + '.',
    open: g.low ? 'Kept open. For the lowest upkeep use a tough low-mow lawn, clover lawn or gravel instead of fine turf.' : 'Kept open for play, a patio or outdoor living.',
    keep: 'Under existing trees: keep the root zone undisturbed and use shade-tolerant groundcovers.',
    vegx: 'Your existing vegetable patch, kept where it is. Rotate crop families through its beds each year as below.',
    paddock: 'Grazing or pasture, left unplanted. Keep clumps of shade trees for stock, and fence any new planting until it is established.',
    shelter: 'A windbreak of trees and tall shrubs along the outer boundary. Fence it from stock for the first 3 to 5 years.',
    channel: 'The stream itself. Leave it unplanted and keep its banks undisturbed.',
    streamside: 'A planted buffer each side of the stream. Dense, wet-tolerant natives hold the banks, shade the water, filter runoff and give habitat. Fence it from stock. In New Zealand, stock exclusion rules can require fencing streams more than 1 m wide; check with your regional council.',
    riparian: 'The lowest, wettest ground the elevation model shows (a guess: check it on the ground). Planting wet-tolerant natives here slows runoff, filters sediment and keeps stock off soft ground. Fence it from stock.',
    trough: 'Around the trough: lay a gravel or concrete pad to stop pugging, make sure overflow drains away from waterways, and plant shade trees nearby, fenced until established.',
    asis: 'You marked this to be left as it is.',
    path: 'A 50–60 cm gravel strip against walls keeps soil and splash off cladding and lets water drain away from foundations.',
  };
  h += zs.map(z => {
    const picks = z.picks || [];
    const list = z.beds ? z.beds.map((b, i) => `<li><b>Bed ${i + 1}, ${b.fam}:</b> ${b.crops.map(s => esc(s.pl.n)).join(', ') || 'nothing suitable'}</li>`).join('')
      : picks.map(s => `<li><b>${esc(s.pl.n)}</b> <i class="src">${esc(s.pl.s)}</i>${s.count ? ` × ${s.count}` : ''}<br><span class="src">${esc(KNAME[s.pl.k])}${s.why.length ? ', ' + esc(s.why.join(', ')) : ''}</span>${s.warn.length ? `<br><span class="warnline">${esc(s.warn.join('. '))}</span>` : ''}</li>`).join('');
    return `<div class="zone"><h4><i style="background:${ZONES[z.z][1]}"></i>${esc(ZONES[z.z][0])}</h4><p class="src">${Math.round(z.area)} m², mostly ${sunTxt[z.sunL]} (${r1(z.sunAvg)} h at the equinox)</p><p>${zDesc[z.z]}</p>${list ? '<ul>' + list + '</ul>' : ''}${!NOPLANT.includes(z.z) && !picks.length ? '<p class="warnline">No plant in the library fits every condition here with your dislikes. Try removing a dislike.</p>' : ''}</div>`;
  }).join('');
  const mz = plan.zoneInfo.market;
  if (mz) {
    const beds = Math.max(1, Math.floor(mz.area / (1.2 * 10)));
    const water = Math.round(mz.area * .6 * 25 / 1000); // 25 mm a week over the bed area, m³
    h += `<h2>Market garden</h2><ul>
      <li>About ${fmt(mz.area)} m², or roughly ${beds > 40 ? Math.round(beds / 3) + ' beds of 75 cm × 30 m' : beds + ' beds of 75 cm × 10 m'} with 45 cm paths. Keep every bed the same size so covers, drip lines and seed amounts all fit any bed.</li>
      <li>Grow quick, high-value crops (salad greens, radish, spring onions) in short successions every 2–3 weeks, so something is ready to sell each week. Leave longer crops such as garlic and tomatoes to fill the gaps.</li>
      <li>Water: in summer the beds need about ${fmt(water)} m³ (${fmt(water * 1000)} L) a week. Run drip lines or soaker hoses on a timer from a reliable supply.</li>
      <li>Set up a shaded washing and packing area near water and the road, with a cool place to store picked produce.</li>
      <li>Before you sell, check your local food safety and registration rules for selling fresh produce, and whether your council allows roadside stalls.</li>
    </ul>`;
  }
  // drainage
  const dr = [];
  if (plan.rainA) dr.push(`A rain garden of about ${Math.round(plan.rainA)} m², ${esc(plan.rainNote)}. Keep it at least 3 m from buildings and check where underground services run before digging.`);
  if (plan.drains.some(d => d.t === 'swale')) dr.push('A swale or cut-off drain uphill of the house (dashed blue line) catches runoff from upslope and steers it around the building.');
  if (plan.drains.some(d => d.t === 'pipe')) dr.push('Send the nearest downpipe overflow to the rain garden (dotted line). Confirm with your council whether stormwater must go to a public drain.');
  if (plan.streamCount) dr.push(`${plan.streamCount} stream${plan.streamCount > 1 ? 's' : ''} ${plan.streamOwn ? '(including ones you drew) ' : 'from OpenStreetMap '}cross${plan.streamCount > 1 ? '' : 'es'} or run near the property. Keep a planted buffer of at least ${plan.A > 5000 ? 10 : 3} m each side, keep fertiliser and stock out of it, and don't send rain garden or trough overflow straight into the water.`);
  else if (plan.large) dr.push('No stream is mapped here. If one runs through the property, draw it with Draw stream on the Property tab.');
  if (dc.k === 'slow') dr.push('Heavy soil: dig in compost rather than sand, avoid working it when wet, and use raised beds for vegetables.');
  if (dc.k === 'fast') dr.push('Free-draining soil: mulch 75 mm deep and add compost every year to hold moisture.');
  if (plan.fall < .4) dr.push('The elevation model shows the site as nearly flat, so it can\'t see small dips. Watch where puddles sit after heavy rain and mark them as wet spots to move the rain garden.');
  if (plan.slope > .15) dr.push('Slopes over 15% erode easily: plant across the slope and keep the ground covered.');
  h += `<h3>Drainage</h3><ul>${dr.map(x => `<li>${x}</li>`).join('')}</ul>`;
  // sustainability
  const harvest = c && plan.roof ? plan.roof * c.rain * .8 : 0;
  const tank = clamp(Math.round(plan.planted * 25 * 3 / 500) * 500, 1000, 10000);
  const nats = Object.values(plan.zoneInfo).flatMap(z => z.picks || []).filter(s => isNative(s.pl, plan.ctx));
  const allP = Object.values(plan.zoneInfo).flatMap(z => z.picks || []);
  const sus = [];
  if (harvest) sus.push(`Your roofs could collect about ${fmt(harvest / 1000)} m³ (${fmt(harvest)} L) of rain a year. A tank of about ${fmt(tank)} L covers three dry weeks for the planted area.`);
  sus.push(`Mulch: about ${r1(plan.planted * .075)} m³ covers the ${fmt(plan.planted)} m² of planted area 75 mm deep. It cuts watering and weeding.`);
  if (allP.length && plan.ctx.reg.length) sus.push(`${Math.round(nats.length / allP.length * 100)}% of the chosen species are native here${nats.length ? ', which supports local insects and birds' : ''}.`);
  else if (allP.length) sus.push(`SiteFlora doesn't have a list of native plants for ${plan.ctx.cc || 'this country'} yet, so "Prefer native plants" can't favour local species here. Your local garden centre or council can suggest natives.`);
  const weeds = allP.filter(s => isWeed(s.pl, plan.ctx));
  if (weeds.length) sus.push(`${[...new Set(weeds.map(s => s.pl.n))].join(', ')} can spread into the wild in this region. Check your local pest-plant list, or turn on "Prefer native plants" to leave them out.`);
  sus.push('Set aside a corner near the vegetable beds for compost bins and feed the garden with what you prune.');
  h += `<h3>Sustainable design</h3><ul>${sus.map(x => `<li>${x}</li>`).join('')}</ul>`;
  // timing and this week
  const tm = [];
  const south = plan.south;
  tm.push(`Plant trees, shrubs and hedges in autumn to early winter (${south ? 'April–July' : 'October–January'}) so roots establish before summer.`);
  if (c && (c.lastSpring != null)) tm.push(`Sow or plant frost-tender crops after ${doyLabel(c.lastSpring)}, the typical last frost.`);
  if (f) {
    const rain7 = f.daily.precipitation_sum.reduce((a, b) => a + (b || 0), 0), et = f.daily.et0_fao_evapotranspiration.reduce((a, b) => a + (b || 0), 0);
    tm.push(`This week: ${r1(rain7)} mm of rain forecast against about ${r1(et)} mm lost to evaporation. ${rain7 < et * .6 ? 'Water new plantings deeply once or twice.' : 'Rain should cover new plantings.'}`);
    if (f.soilT != null) tm.push(`Soil is about ${r1(f.soilT)} °C. ${f.soilT >= 16 ? 'Warm enough to sow beans, courgettes and pumpkins.' : f.soilT >= 10 ? 'Fine for peas, lettuce, brassicas and roots; wait for warm crops.' : 'Too cold for most seed: plant out hardy seedlings instead.'}`);
  }
  h += `<h3>When to plant</h3><ul>${tm.map(x => `<li>${x}</li>`).join('')}</ul>`;
  h += `<div class="row wrap"><button id="copyPlan" class="ghost">Copy plant list</button></div>`;
  h += `<details class="datanotes"><summary>What this plan guesses</summary><ul>
    ${plan.large ? `<li>This is a large property, so garden zones stay within ${plan.homeR} m of buildings and the rest is treated as paddock, shelterbelt or wet gully. Draw your own zones to change that.</li>` : ''}
    <li>Zones are laid out on a ${r1(plan.cs)} m grid${plan.CS > plan.cs + .01 ? ` near buildings and your garden zones, and a ${r1(plan.CS)} m grid elsewhere` : ''}. Plant positions show spacing and drifts, not surveyed planting points.</li>
    <li>Sun is modelled at the equinox from mapped buildings and trees. Fences, walls and neighbours' trees are missing unless added.</li>
    <li>Soil (250 m) and elevation (90 m) are regional models. Climate comes from a 10–25 km reanalysis grid, which smooths coastal and frost-hollow effects.</li>
    <li>The plant library has ${PLANTS.length} species with general hardiness and soil ranges. Check local nurseries and any regional pest-plant lists before buying.</li>
    ${p.bsrc !== 'parcel' ? '<li>The boundary isn\'t from survey data.</li>' : ''}</ul></details>`;
  el.innerHTML = h;
  $('#copyPlan').onclick = async () => { try { await navigator.clipboard.writeText(planText()); flash('Plant list copied.'); } catch (e) { flash('Copy was blocked by the browser.'); } };
}

/* ---------- misc ---------- */
let flashT;
function flash(t) {
  const h = $('#hint'); if (mode) return;
  h.innerHTML = '<span>' + esc(t) + '</span>'; h.hidden = false; clearTimeout(flashT); flashT = setTimeout(() => { if (!mode) h.hidden = true; }, 3500);
}
function scaleRow(p) {
  const el = $('#scaleRow'); el.hidden = !(p && p.goals.prod); if (el.hidden) return;
  const A = propArea(p), canMarket = !A || A >= MARKET_MIN;
  if (!canMarket && p.goals.scale === 'market') p.goals.scale = 'kitchen';
  $('#gScale').value = p.goals.scale || 'kitchen';
  $('#gScale').querySelector('[value=market]').disabled = !canMarket;
  $('#scaleNote').textContent = (p.goals.scale === 'market' ? 'A larger block of standard 75 cm beds on the best sunny, free-draining ground, planned for growing to sell, with succession sowing.'
    : 'Sized to keep a household in seasonal vegetables all year, close to the house.') + (canMarket ? '' : ` A market garden needs about ${fmt(MARKET_MIN)} m² or more; this property is about ${fmt(A)} m².`);
}
$('#gScale').onchange = e => { const p = prop(); if (!p) return; p.goals.scale = e.target.value; save(); scaleRow(p); replan(); };
function renderProp() {
  const p = prop();
  $('#propName').value = p ? p.name : '';
  $('#addr').value = p ? p.address : '';
  if (p) checks($('#goals'), p.goals, () => { scaleRow(p); replan(); }); else $('#goals').innerHTML = '<p class="note">Create a property to set its goals.</p>';
  scaleRow(p);
  $('#soilTex').value = p?.soilOv?.tex || ''; $('#soilPh').value = p?.soilOv?.ph || '';
  $('#welcome').hidden = !!(p && p.lat != null);
  $('#analyse').textContent = p?.site ? 'Refresh data and plan' : 'Analyse site and make plan';
  $('#steps').innerHTML = '';
}
function renderAll() {
  setMode(null); undoStack = []; $('#undo').disabled = true;
  renderUsers(); renderPropSel(); renderProp(); renderMe(); drawProp(); replan();
  const p = prop();
  if (p?.boundary.length) map.fitBounds(L.latLngBounds(allPts(p)), {padding: [24, 24], maxZoom: 21});
  else if (p?.lat != null) map.setView([p.lat, p.lon], 18);
  refreshForecast(p);
}
renderAll();
if (NP?.Preferences) NP.Preferences.get({key: KEY}).then(r => {
  if (!r?.value) { save(); return; }
  const d = JSON.parse(r.value);
  if (Array.isArray(d.users) && (d.savedAt || 0) > (db.savedAt || 0)) { db = d; for (const u of db.users) for (const p of u.props) { p.extra ||= []; p.uzones ||= []; p.troughs ||= []; p.streams ||= []; } window.SiteFlora.db = db; renderAll(); }
}).catch(e => console.warn('native load failed', e));
new MutationObserver(() => { for (const td of document.querySelectorAll('.stack td:not([data-l])')) { const t = td.closest('table'); td.dataset.l = t.rows[0].cells[td.cellIndex]?.textContent || ''; } }).observe(document.body, {childList: true, subtree: true});
if ('serviceWorker' in navigator && location.protocol === 'https:' && !NATIVE) navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline cache unavailable', e));
window.addEventListener('offline', () => flash('You\'re offline. Saved plans still work; new analysis needs a connection.'));
window.SiteFlora = {db, plan: () => plan, replan};
}
