// SiteFlora calendar: planting, harvest and care timings worked out from the property's own climate.
{
'use strict';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Crop timing. t: [min,max] mean air temperature (°C) that suits sowing/planting out; soil: min soil temp to sow;
// tender: killed by frost; mat: days from sowing (or planting out) to first harvest; hv: weeks of picking;
// ind: weeks raised indoors before planting out (0 = sow direct); succ: weeks between repeat sowings.
// General guide values for home gardens, compiled for this app.
const CROPS = {
  'Tomato': {t: [15, 26], soil: 16, tender: 1, mat: 75, hv: 10, ind: 7},
  'Courgette': {t: [15, 28], soil: 16, tender: 1, mat: 50, hv: 9, ind: 3, succ: 8},
  'Pumpkin': {t: [15, 28], soil: 16, tender: 1, mat: 100, hv: 4, ind: 3},
  'Capsicum': {t: [17, 28], soil: 18, tender: 1, mat: 80, hv: 8, ind: 9},
  'Climbing beans': {t: [15, 27], soil: 16, tender: 1, mat: 60, hv: 6, succ: 4},
  'Peas': {t: [8, 17], soil: 7, mat: 65, hv: 4, succ: 3},
  'Broad beans': {t: [5, 15], soil: 5, mat: 120, hv: 5},
  'Salad greens': {t: [7, 22], soil: 5, mat: 30, hv: 3, succ: 2},
  'Radish': {t: [6, 22], soil: 5, mat: 28, hv: 2, succ: 2},
  'Spring onion': {t: [8, 24], soil: 8, mat: 70, hv: 4, succ: 4},
  'Cucumber': {t: [17, 28], soil: 18, tender: 1, mat: 55, hv: 8, ind: 3, succ: 6},
  'Lettuce': {t: [8, 21], soil: 7, mat: 50, hv: 3, ind: 3, succ: 3},
  'Silverbeet': {t: [8, 24], soil: 8, mat: 55, hv: 20},
  'Kale': {t: [6, 21], soil: 7, mat: 60, hv: 16, ind: 4},
  'Spinach': {t: [6, 18], soil: 5, mat: 45, hv: 4, succ: 3},
  'Broccoli': {t: [8, 19], soil: 7, mat: 80, hv: 4, ind: 5, succ: 4},
  'Carrot': {t: [8, 24], soil: 8, mat: 75, hv: 6, succ: 4},
  'Beetroot': {t: [8, 24], soil: 8, mat: 60, hv: 6, succ: 4},
  'Potato': {t: [10, 22], soil: 8, tender: 1, mat: 100, hv: 4},
  'Garlic': {t: [5, 14], soil: 4, mat: 210, hv: 3, autumn: 1},
  'Onion': {t: [8, 18], soil: 8, mat: 150, hv: 3, ind: 8},
  'Kūmara': {t: [18, 28], soil: 18, tender: 1, mat: 130, hv: 3},
  'Basil': {t: [18, 28], soil: 18, tender: 1, mat: 40, hv: 10, ind: 5, succ: 6},
  'Parsley': {t: [8, 22], soil: 8, mat: 70, hv: 20, ind: 5},
};
// Perennials: harvest months and care tasks, written for the southern hemisphere (shifted 6 months in the north).
// Typical months for temperate New Zealand; they move a few weeks with climate and variety.
const PER = {
  'Apple (dwarf)': {hv: [2, 3, 4], care: {7: 'Winter prune', 8: 'Winter prune and copper spray at bud swell', 10: 'Thin fruitlets', 11: 'Codling moth traps'}},
  'Pear': {hv: [2, 3, 4], care: {7: 'Winter prune', 8: 'Copper spray at bud swell', 11: 'Thin fruitlets'}},
  'Plum': {hv: [1, 2], care: {2: 'Prune after harvest (not in winter, to avoid silver leaf)', 9: 'Feed with compost'}},
  'Sour cherry': {hv: [12, 1], care: {2: 'Prune after harvest', 11: 'Net against birds'}},
  'Fig': {hv: [2, 3, 4], care: {7: 'Light winter prune', 10: 'Feed and mulch'}},
  'Feijoa': {hv: [3, 4, 5, 6], care: {9: 'Feed and mulch', 7: 'Light prune to shape'}},
  'Lemon (Meyer)': {hv: [5, 6, 7, 8, 9, 10], care: {9: 'Feed citrus fertiliser', 2: 'Feed citrus fertiliser', 11: 'Watch for scale and aphids'}},
  'Mandarin': {hv: [5, 6, 7, 8], care: {9: 'Feed citrus fertiliser', 2: 'Feed citrus fertiliser'}},
  'Avocado': {hv: [9, 10, 11, 12, 1], care: {9: 'Feed and mulch thickly', 3: 'Feed'}},
  'Persimmon': {hv: [4, 5, 6], care: {7: 'Winter prune', 10: 'Feed'}},
  'Olive': {hv: [5, 6, 7], care: {9: 'Prune after flowering risk passes', 10: 'Feed'}},
  'Hazelnut': {hv: [3, 4], care: {7: 'Remove suckers, light prune'}},
  'Blueberry': {hv: [12, 1, 2], care: {9: 'Feed with acid fertiliser', 11: 'Net against birds', 7: 'Prune old canes'}},
  'Raspberry': {hv: [12, 1, 2, 3], care: {7: 'Cut out old canes, tie in new', 9: 'Feed and mulch'}},
  'Strawberry': {hv: [11, 12, 1, 2], care: {9: 'Mulch with straw', 4: 'Replant runners'}},
  'Currant': {hv: [12, 1], care: {7: 'Winter prune'}},
  'Grape': {hv: [2, 3, 4], care: {7: 'Winter prune to spurs', 11: 'Thin leaves for sun on bunches'}},
  'Passionfruit': {hv: [2, 3, 4, 5, 6], care: {9: 'Feed and prune lightly', 12: 'Water deeply in dry spells'}},
  'Kiwifruit': {hv: [5, 6], care: {7: 'Winter prune', 12: 'Summer prune'}},
  'Rhubarb': {hv: [9, 10, 11, 12, 1, 2], care: {7: 'Mulch with compost', 10: 'Remove flower stalks'}},
  'Asparagus': {hv: [9, 10, 11], care: {5: 'Cut down yellow ferns', 7: 'Mulch with compost'}},
};
const GENERAL = {1: 'Water deeply, not often; keep mulch topped up', 3: 'Sow green manure in empty beds', 5: 'Plant trees, shrubs and hedges as the soil cools', 6: 'Plant bare-root fruit trees', 7: 'Plant bare-root fruit trees; prune roses', 9: 'Weed and mulch before the spring flush', 10: 'Spread compost on beds before planting', 12: 'Check irrigation; water new plantings'};

const WK = 52;
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const daysSince = s => Math.round((parseD(today()) - parseD(s)) / 864e5);
const nice = s => parseD(s).toLocaleDateString('en', {day: 'numeric', month: 'short'});
const ACTS = {sowed: 'Sowed', 'sowed-tray': 'Sowed in trays', planted: 'Planted out', harvested: 'Harvested', note: 'Note'};
const wrap = w => ((w % WK) + WK) % WK;
// Smooth daily climate from the 12 monthly means: value at week w (0 = first week of January).
function curve(arr) { return w => { const m = (w * 7 + 3.5) / 30.44 - .5, i = Math.floor(m), f = m - i; return arr[wrap(i) % 12] * (1 - f) + arr[(wrap(i) + 1) % 12] * f; }; }

function windows(crop, c) {
  const months = c.months, Tm = curve(months.map(m => (m.mx + m.mn) / 2)), Tn = curve(months.map(m => m.mn));
  const doyW = d => d == null ? null : Math.floor(d / 7);
  const ls = doyW(c.lastSpring), fa = doyW(c.firstAut), frosty = ls != null && fa != null;
  const inFrostSeason = w => { if (!frosty) return Tn(w) < 1; return fa <= ls ? (w >= fa && w <= ls) : (w >= fa || w <= ls); };
  const matW = Math.ceil(crop.mat / 7);
  const plantOK = w => {
    const t = Tm(w);
    if (t < crop.t[0] || t > crop.t[1]) return false;
    if (crop.tender && (inFrostSeason(w) || Tn(w) < 5)) return false;
    if (crop.autumn && !(Tm(w + 6) < Tm(w) - .5)) return false; // autumn-planted crops go in while temperatures fall
    for (let k = 1; k <= matW; k++) { // the crop must survive to harvest
      const ww = w + k;
      if (Tm(ww) < crop.t[0] - 4) return false;
      if (crop.tender && (inFrostSeason(ww) || Tn(ww) < 3)) return false;
      if (!crop.autumn && Tm(ww) > crop.t[1] + 5) return false; // bolts in heat
    }
    return true;
  };
  const plant = Array.from({length: WK}, (_, w) => plantOK(w));
  const indoor = Array(WK).fill(false), harvest = Array(WK).fill(false);
  plant.forEach((ok, w) => {
    if (!ok) return;
    if (crop.ind) for (let k = 1; k <= crop.ind; k++) indoor[wrap(w - k)] = true;
    for (let k = matW; k < matW + (crop.hv || 4); k++) {
      const ww = w + k;
      if (crop.tender && (inFrostSeason(ww) || Tn(ww) < 2)) break;
      harvest[wrap(ww)] = true;
    }
  });
  return {plant, indoor, harvest, any: plant.some(Boolean)};
}

// Crops and perennials in the property's plan
function planCrops(plan) {
  const ann = new Set(), per = new Set();
  for (const z of Object.values(plan.zoneInfo)) for (const s of z.picks || []) {
    if (CROPS[s.pl.n]) ann.add(s.pl.n);
    if (PER[s.pl.n]) per.add(s.pl.n);
  }
  return {ann: [...ann], per: [...per]};
}

const nowWeek = () => { const d = new Date(), s = new Date(d.getFullYear(), 0, 1); return clampW(Math.floor((d - s) / 864e5 / 7)); };
const clampW = w => Math.min(WK - 1, Math.max(0, w));
const curMonth = () => new Date().getMonth() + 1;
const perMonth = (m, south) => south ? m : ((m + 5) % 12) + 1; // southern-hemisphere month -> local month

function render(el, ctx) {
  const {p, plan} = ctx;
  if (!plan || !p.site?.climate) { el.innerHTML = '<p class="empty">Analyse a property to get its planting calendar. Dates come from that property\'s frost dates, temperatures and forecast.</p>'; return; }
  const c = p.site.climate, south = plan.south, extra = (p.calExtra || []);
  const fromPlan = planCrops(plan);
  const starter = !fromPlan.ann.length && !extra.some(n => CROPS[n]);
  if (starter) fromPlan.ann = ['Lettuce', 'Tomato', 'Courgette', 'Climbing beans', 'Carrot', 'Silverbeet', 'Peas', 'Garlic'];
  const annNames = [...new Set([...fromPlan.ann, ...extra.filter(n => CROPS[n])])];
  const perNames = [...new Set([...fromPlan.per, ...extra.filter(n => PER[n])])];
  const W = nowWeek();
  const win = Object.fromEntries(annNames.map(n => [n, windows(CROPS[n], c)]));
  const soilT = p.site.fc?.soilT;

  // ---- this week ----
  const diary = (p.diary ||= []);
  const lastSow = n => diary.filter(e => e.crop === n && /sowed|planted/.test(e.action)).sort((a, b) => b.date.localeCompare(a.date))[0];
  const sowNow = [], soon = [], pickNow = [];
  for (const n of annNames) {
    const w = win[n], cr = CROPS[n];
    const how = w.indoor[W] && w.plant[W] ? 'sow in trays, or plant out bought seedlings' : w.indoor[W] ? 'sow in trays indoors' : w.plant[W] ? (cr.ind ? 'plant seedlings out' : 'sow outdoors') : '';
    const ls = lastSow(n), since = ls ? daysSince(ls.date) : null;
    if (how && ls && cr.succ && since < cr.succ * 7) continue; // sown recently: wait for the next succession
    if (how && ls && !cr.succ && since < 120) continue; // one sowing a season is enough
    if (how) sowNow.push({n, act: w.plant[W] ? (cr.ind ? 'planted' : 'sowed') : 'sowed-tray', last: ls && cr.succ ? `last sown ${since} days ago: time for the next sowing` : '', how, note: [w.indoor[W] && !w.plant[W] ? `plant out in about ${cr.ind} weeks` : '', cr.succ ? `repeat every ${cr.succ} weeks for a steady supply` : ''].filter(Boolean).join('; '), soilWarn: w.plant[W] && !cr.ind && soilT != null && cr.soil && soilT < cr.soil ? `soil is ${Math.round(soilT)} °C, below the ${cr.soil} °C it likes` : ''});
    else for (let k = 1; k <= 4; k++) if (w.plant[wrap(W + k)] || w.indoor[wrap(W + k)]) { soon.push({n, wk: k, how: w.indoor[wrap(W + k)] ? 'sow indoors' : (cr.ind ? 'plant out' : 'sow')}); break; }
    if (w.harvest[W]) pickNow.push(n);
  }
  const m = curMonth(), perJobs = [];
  for (const n of perNames) {
    const d = PER[n];
    if (d.hv.some(hm => perMonth(hm, south) === m)) pickNow.push(n);
    for (const [cm, task] of Object.entries(d.care)) if (perMonth(+cm, south) === m) perJobs.push({n, task});
  }
  const gen = Object.entries(GENERAL).find(([gm]) => perMonth(+gm, south) === m);
  // weather alerts
  const alerts = [], f = p.site.fc;
  if (f) {
    const d = f.daily, day = i => new Date(d.time[i] + 'T12:00').toLocaleDateString('en', {weekday: 'long'});
    const frost = d.temperature_2m_min.findIndex(t => t <= 2);
    if (frost >= 0) alerts.push(`Frost risk ${day(frost)} (low of ${Math.round(d.temperature_2m_min[frost])} °C). Cover tender plants or hold off planting out.`);
    const hot = d.temperature_2m_max.findIndex(t => t >= 30);
    if (hot >= 0) alerts.push(`Hot day ${day(hot)} (${Math.round(d.temperature_2m_max[hot])} °C). Water deeply the evening before and shade seedlings.`);
    const wet = d.precipitation_sum.findIndex(r => r >= 25);
    if (wet >= 0) alerts.push(`Heavy rain ${day(wet)} (${Math.round(d.precipitation_sum[wet])} mm). Don't sow fine seed just before it; check drains.`);
    const rain = d.precipitation_sum.reduce((a, b) => a + (b || 0), 0), et = d.et0_fao_evapotranspiration.reduce((a, b) => a + (b || 0), 0);
    alerts.push(rain < et * .6 ? `Dry week ahead: ${Math.round(rain)} mm of rain against ${Math.round(et)} mm drying. Water seedlings and new plants twice this week.` : `${Math.round(rain)} mm of rain forecast, enough for established beds this week.`);
  }
  const li = a => a.length ? '<ul>' + a.join('') + '</ul>' : '';
  let h = `<h2>This week</h2><p class="src">${new Date().toLocaleDateString('en', {day: 'numeric', month: 'long'})}${soilT != null ? `, soil ${Math.round(soilT)} °C` : ''}. Based on this property's climate and forecast.</p>`;
  h += `<div class="week">`;
  h += `<section><h3>Sow and plant</h3>${sowNow.length ? li(sowNow.map(s => `<li><b>${esc(s.n)}</b>: ${esc(s.how)}${s.note ? `<br><span class="src">${esc(s.note)}</span>` : ''}${s.last ? `<br><span class="src">${esc(s.last)}</span>` : ''}${s.soilWarn ? `<br><span class="warnline">${esc(s.soilWarn)}</span>` : ''}<br><button class="ghost log" data-crop="${esc(s.n)}" data-act="${s.act}">Done: log it</button></li>`)) : '<p class="note">Nothing from your plan is due this week.</p>'}
    ${soon.length ? `<p class="src">Coming up: ${soon.map(s => `${esc(s.n)} (${esc(s.how)} in ${s.wk} week${s.wk > 1 ? 's' : ''})`).join(', ')}</p>` : ''}</section>`;
  h += `<section><h3>Harvest</h3>${pickNow.length ? li(pickNow.map(n => `<li>${esc(n)} <button class="ghost log" data-crop="${esc(n)}" data-act="harvested">Log harvest</button></li>`)) : '<p class="note">Nothing ready yet.</p>'}<p class="src">Assumes crops went in during their best window.</p></section>`;
  h += `<section><h3>Jobs</h3>${li([...perJobs.map(j => `<li><b>${esc(j.n)}</b>: ${esc(j.task)}</li>`), ...(gen ? [`<li>${esc(gen[1])}</li>`] : [])]) || '<p class="note">No routine jobs this month.</p>'}</section>`;
  if (alerts.length) h += `<section><h3>Weather</h3>${li(alerts.map(a => `<li>${esc(a)}</li>`))}</section>`;
  h += `</div>`;

  // ---- year timeline ----
  const startM = new Date().getMonth();
  const months = Array.from({length: 12}, (_, i) => (startM + i) % 12);
  const startW = Math.floor(startM * 52 / 12);
  const cells = arr => { let s = '', i = 0; while (i < WK) { const w = wrap(startW + i); const v = arr(w); let j = i + 1; while (j < WK && arr(wrap(startW + j)) === v) j++; if (v) s += `<i class="b-${v}" style="left:${i / WK * 100}%;width:${(j - i) / WK * 100}%"></i>`; i = j; } return s; };
  const now = ((W - startW + WK) % WK) / WK * 100;
  h += `<h2>Your year</h2>${starter ? '<p class="note">Your plan has no vegetable beds yet, so these are popular starter crops. Draw a vegetable zone or add crops below to make it yours.</p>' : ''}<p class="src">Best windows for this property, starting this month. <span class="key"><i class="b-ind"></i>sow indoors <i class="b-plant"></i>sow or plant out <i class="b-hv"></i>harvest</span></p>`;
  h += `<div class="tl"><div class="tl-head"><span></span><div>${months.map(i => `<b>${MON[i]}</b>`).join('')}</div></div>`;
  const rows = [];
  for (const n of annNames) {
    const w = win[n], cr = CROPS[n];
    if (!w.any) { rows.push(`<div class="tl-row"><span>${esc(n)}</span><div class="tl-bar"><em>Too ${Math.max(...c.months.map(m => (m.mx + m.mn) / 2)) < cr.t[0] + 2 ? 'cool' : 'warm'} here for a reliable crop</em></div></div>`); continue; }
    rows.push(`<div class="tl-row"><span>${esc(n)}${cr.succ ? `<small>repeat every ${cr.succ} wk</small>` : ''}</span><div class="tl-bar">${cells(x => w.harvest[x] ? 'hv' : '')}${cells(x => w.indoor[x] ? 'ind' : '')}${cells(x => w.plant[x] ? 'plant' : '')}<u style="left:${now}%"></u></div></div>`);
  }
  for (const n of perNames) {
    const d = PER[n], hvW = new Set(d.hv.map(hm => perMonth(hm, south) - 1));
    const care = Object.entries(d.care).map(([cm, t]) => ({m: perMonth(+cm, south) - 1, t}));
    rows.push(`<div class="tl-row per"><span>${esc(n)}<small>typical months</small></span><div class="tl-bar">${cells(x => hvW.has(Math.min(11, Math.floor(x * 12 / WK))) ? 'hv' : '')}${care.map(cj => `<b class="care" style="left:${(((cj.m - startM + 12) % 12) + .5) / 12 * 100}%" title="${esc(cj.t)}">●</b>`).join('')}<u style="left:${now}%"></u></div></div>`);
  }
  h += rows.join('') + '</div>';
  if (perNames.length) h += '<p class="src">Dots mark care jobs for fruit and perennials: tap or hover for the job.</p>';
  // ---- bed plan with rotation ----
  const vz = ['veg', 'vegx', 'market'].map(z => plan.zoneInfo[z]).filter(z => z && z.beds && z.beds.length);
  if (vz.length) {
    const yr = new Date().getFullYear();
    if (!p.rotStart) { p.rotStart = yr; ctx.save(); }
    const FAM = ['leafy', 'fruiting', 'root', 'legume'], FAMN = {leafy: 'Leafy greens and brassicas', fruiting: 'Fruiting crops', root: 'Roots and onions', legume: 'Peas and beans'};
    const off = yr - p.rotStart;
    const famOf = n => (window.PLANTS.find(x => x.n === n) || {}).fam;
    // warm half of the year (Oct–Mar in the south, Apr–Sep in the north) vs cool half, by week ranges
    const warmW = w => { const m = Math.floor(w * 12 / WK) + 1; return south ? (m >= 10 || m <= 3) : (m >= 4 && m <= 9); };
    const seasonCrops = (fam, warm) => Object.keys(CROPS).filter(n => famOf(n) === fam).filter(n => { const wd = windows(CROPS[n], c); return wd.plant.some((ok, w) => ok && warmW(w) === warm); });
    const rows = [];
    vz.forEach(z => z.beds.forEach((b, i) => {
      const f0 = FAM[(FAM.indexOf(b.fam) + off) % 4], f1 = FAM[(FAM.indexOf(b.fam) + off + 1) % 4];
      const su = seasonCrops(f0, true), wi = seasonCrops(f0, false);
      rows.push(`<tr><td>${esc(z.z === 'vegx' ? 'Existing patch' : z.z === 'market' ? 'Market block' : 'New beds')} ${i + 1}</td><td><b>${esc(FAMN[f0])}</b></td><td>${esc(su.join(', ') || 'Green manure (mustard, phacelia or lupin)')}</td><td>${esc(wi.join(', ') || (f0 === 'legume' ? 'Broad beans' : 'Green manure (oats, lupin or broad beans)'))}</td><td class="src">${esc(FAMN[f1])}</td></tr>`);
    }));
    h += `<h2>Bed plan for ${yr}</h2><p class="src">Each bed grows one crop family this year and moves on to the next family next year, so pests and diseases don't build up.</p>
      <div class="scroll"><table class="beds stack"><thead><tr><th>Bed</th><th>This year</th><th>Warm season</th><th>Cool season</th><th>Next year</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  // ---- diary ----
  const exp = [];
  for (const e of diary) {
    const cr = CROPS[e.crop]; if (!cr || !/sowed|planted/.test(e.action)) continue;
    const first = addDays(e.date, (e.action === 'sowed-tray' ? (cr.ind || 0) * 7 : 0) + cr.mat), end = addDays(first, (cr.hv || 4) * 7);
    if (daysSince(end) > 0) continue;
    const got = diary.some(x => x.crop === e.crop && x.action === 'harvested' && x.date >= first);
    exp.push({crop: e.crop, first, end, got, from: e});
  }
  exp.sort((a, b) => a.first.localeCompare(b.first));
  const totals = {};
  diary.filter(e => e.action === 'harvested' && e.qty && daysSince(e.date) < 365).forEach(e => { const k = e.crop + '|' + (e.unit || ''); totals[k] = (totals[k] || 0) + +e.qty; });
  const allNames = [...new Set([...Object.keys(CROPS), ...Object.keys(PER)])].sort();
  h += `<h2>Garden diary</h2>`;
  if (exp.length) h += `<h3>Expected harvests</h3><ul>${exp.map(x => `<li><b>${esc(x.crop)}</b> from about ${nice(x.first)} to ${nice(x.end)}${x.got ? ' (picking started)' : daysSince(x.first) >= 0 ? ' <span class="warnline">ready now</span>' : ` (in ${-daysSince(x.first)} days)`}<br><span class="src">${esc(ACTS[x.from.action])} ${nice(x.from.date)}</span></li>`).join('')}</ul>`;
  if (Object.keys(totals).length) h += `<h3>Harvested in the last 12 months</h3><ul>${Object.entries(totals).map(([k, v]) => { const [c2, u] = k.split('|'); return `<li>${esc(c2)}: ${Math.round(v * 10) / 10} ${esc(u)}</li>`; }).join('')}</ul>`;
  h += `<form id="logForm" class="logform"><div class="row wrap">
      <input id="logDate" type="date" value="${today()}" aria-label="Date" style="max-width:11em">
      <select id="logAct" aria-label="What you did">${Object.entries(ACTS).map(([k2, v]) => `<option value="${k2}">${v}</option>`).join('')}</select>
      <input id="logCrop" list="calCrops" placeholder="Crop" aria-label="Crop" required>
    </div><div class="row wrap">
      <input id="logQty" type="number" min="0" step="0.1" placeholder="Amount" aria-label="Amount" style="max-width:7em">
      <select id="logUnit" aria-label="Unit" style="max-width:7em"><option>kg</option><option>g</option><option>items</option><option>bunches</option><option>m of row</option><option>plants</option></select>
      <input id="logNote" placeholder="Note (optional)" aria-label="Note">
      <button>Add to diary</button></div></form>
    <datalist id="calCrops">${allNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const recent = diary.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  h += recent.length ? `<ul class="list">${recent.map(e => `<li><span><b>${nice(e.date)}</b> ${esc(ACTS[e.action] || e.action)} ${esc(e.crop)}${e.qty ? `, ${esc(e.qty)} ${esc(e.unit || '')}` : ''}${e.note ? `<br><span class="src">${esc(e.note)}</span>` : ''}</span><button class="ghost" data-del="${esc(e.id)}">Delete</button></li>`).join('')}</ul>` : '<p class="note">Nothing logged yet. Log sowings and harvests here, or with the buttons in This week, and SiteFlora will predict when each crop is ready and remind you about repeat sowings.</p>';
  // add more crops
  const others = Object.keys(CROPS).concat(Object.keys(PER)).filter(n => !annNames.includes(n) && !perNames.includes(n));
  h += `<h3>Add a crop to your calendar</h3><div class="row"><select id="calAdd" aria-label="Crop to add"><option value="">Choose a crop…</option>${others.map(n => `<option>${esc(n)}</option>`).join('')}</select><button id="calAddBtn" class="ghost">Add</button></div>`;
  if (extra.length) h += `<div class="chips">${extra.map((n, i) => `<span>${esc(n)}<button data-i="${i}" aria-label="Remove ${esc(n)}">×</button></span>`).join('')}</div>`;
  h += `<details class="datanotes"><summary>How these dates are worked out</summary><ul>
    <li>Each crop has a temperature range for sowing, a soil temperature, days to harvest and whether frost kills it.</li>
    <li>Windows come from this property's 10-year average temperatures${c.lastSpring != null ? `, typical last spring frost (${esc(dateLabel(c.lastSpring))}) and first autumn frost (${esc(dateLabel(c.firstAut))})` : ' (no air frosts on record)'}. A crop only gets a window if it can reach harvest before frost or cold.</li>
    <li>Variety, microclimate and the actual season shift these by a few weeks. Fruit months are typical for temperate New Zealand.</li></ul></details>`;
  el.innerHTML = h;
  const addLog = e => { diary.push({id: Math.random().toString(36).slice(2, 10), ...e}); ctx.save(); render(el, ctx); };
  el.querySelectorAll('button.log').forEach(b => b.onclick = () => addLog({date: today(), crop: b.dataset.crop, action: b.dataset.act}));
  el.querySelector('#logForm').onsubmit = ev => { ev.preventDefault(); const v = id => el.querySelector(id).value.trim(); if (!v('#logCrop')) return;
    addLog({date: v('#logDate') || today(), action: v('#logAct'), crop: v('#logCrop'), qty: v('#logQty'), unit: v('#logQty') ? v('#logUnit') : '', note: v('#logNote')}); };
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const i = diary.findIndex(e => e.id === b.dataset.del); if (i >= 0) diary.splice(i, 1); ctx.save(); render(el, ctx); });
  const add = el.querySelector('#calAddBtn');
  if (add) add.onclick = () => { const v = el.querySelector('#calAdd').value; if (!v) return; (p.calExtra ||= []).push(v); ctx.save(); render(el, ctx); };
  el.querySelectorAll('.chips button').forEach(b => b.onclick = () => { p.calExtra.splice(+b.dataset.i, 1); ctx.save(); render(el, ctx); });
}
function dateLabel(d) { if (d == null) return 'none'; const dt = new Date(Date.UTC(2021, 0, 1) + d * 864e5); return dt.getUTCDate() + ' ' + MON[dt.getUTCMonth()]; }

window.SFCal = {render, windows, CROPS, PER};
}
