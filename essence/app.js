import { FUELS, haversine, openState, stationsAround, stationsByRef, brandsAround, trendAround, weekChange, searchPlaces } from './data.js';

const RADII = [5, 10, 20, 30];
const SORTS = [
  { key: 'malin',      label: 'Malin',       sub: 'trajet compris', best: 'Le plus malin' },
  { key: 'moins-cher', label: 'Moins cher',  sub: 'prix au litre',  best: 'Le moins cher' },
  { key: 'proche',     label: 'Plus proche', sub: 'distance',       best: 'La plus proche' },
];
const ROAD = 1.3;          // la route est ~30 % plus longue que le vol d'oiseau
const STALE_DAYS = 30;
const PAGE = 15;
const TREND_KM = 30;       // rayon fixe : assez de relevés pour une moyenne stable

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('essence_' + k)) ?? d; } catch { return d; } },
  raw(k, d) { try { return localStorage.getItem('essence_' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('essence_' + k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const clamp = (v, min, max, d) => (Number.isFinite(v) && v >= min && v <= max ? v : d);

const state = {
  fuel: oneOf(store.raw('fuel'), FUELS.map((f) => f.key), 'gazole'),
  radius: oneOf(Number(store.raw('radius')), RADII, 10),
  sort: oneOf(store.raw('sort'), SORTS.map((s) => s.key), 'malin'),
  litres: clamp(Number(store.raw('litres')), 5, 200, 50),
  conso: clamp(Number(store.raw('conso')), 1, 40, 6.5),
  onlyOpen: store.raw('onlyOpen') === 'true',
  noHighway: store.raw('noHighway') === 'true',
  favs: store.get('favs', []),
  recents: store.get('recents', []),
  place: null, stations: [], favStations: null, view: 'list', shown: PAGE, selected: null,
};
if (!Array.isArray(state.favs)) state.favs = [];
if (!Array.isArray(state.recents)) state.recents = [];
const brands = new Map(Object.entries(store.get('brands', {})));

/* ---------- Formatage ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dec = (n, d) => n.toFixed(d).replace('.', ',');
const fmtKm = (k) => (k < 1 ? Math.round(k * 1000) + ' m' : dec(k, 1) + ' km');
const fuelLabel = (k = state.fuel) => FUELS.find((f) => f.key === k).label;
const daysOld = (ts) => (ts ? Math.max(0, Math.floor((Date.now() - ts) / 864e5)) : 0);
const brandOf = (s) => s.brand || brands.get(s.id) || null;
const priceOf = (s) => s.prices[state.fuel]?.p;
/** Coût du plein, aller-retour jusqu'à la station compris. */
const totalCost = (s) => priceOf(s) * (state.litres + 2 * s.km * ROAD * state.conso / 100);

function setStatus(msg, isErr) { $('status').textContent = msg || ''; $('status').classList.toggle('err', !!isErr); }

/* ---------- Réglages ---------- */
function buildChips(id, items, key, onPick) {
  $(id).replaceChildren(...items.map((it) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.v = it.key;
    b.append(it.label);
    if (it.sub) { const s = document.createElement('small'); s.textContent = it.sub; b.append(s); }
    b.onclick = () => { state[key] = it.key; store.set(key, String(it.key)); sync(); onPick(); };
    return b;
  }));
}
function sync() {
  for (const [id, key] of [['fuel-chips', 'fuel'], ['radius-chips', 'radius'], ['sort-chips', 'sort']]) {
    for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset.v === String(state[key])));
  }
  $('opt-sum').textContent = [`${state.radius} km`, SORTS.find((s) => s.key === state.sort).label, `${state.litres} L`,
    state.onlyOpen && 'ouvertes', state.noHighway && 'hors autoroute'].filter(Boolean).join(' · ');
}

/* ---------- Chargement ---------- */
let ctl = null;
async function load({ refit = true } = {}) {
  if (!state.place) return;
  ctl?.abort();
  const { signal } = (ctl = new AbortController());
  const place = state.place, km = state.radius;
  state.shown = PAGE; state.failed = false; select(null);
  $('search-here').hidden = true;
  setStatus('Recherche des stations…');
  $('view-list').classList.add('busy');
  try {
    const r = await stationsAround(place, km, signal);
    if (signal.aborted) return;
    state.stations = r.list;
    state.note = !r.covered ? 'Ce service couvre la France et l’Espagne.'
      : r.partial ? 'Une des sources de prix ne répond pas : liste incomplète.' : '';
    render(refit);
    loadTrend();
    if (r.list.some((s) => s.country === 'FR' && !brandOf(s))) {
      const found = await brandsAround(place, km, signal).catch(() => null);
      if (signal.aborted || !found) return;
      found.forEach((v, k) => brands.set(k, v));
      store.set('brands', Object.fromEntries([...brands].slice(-3000)));
      render(false);
    }
  } catch (e) {
    if (signal.aborted) return;
    state.stations = []; state.failed = true; render(refit);
  } finally {
    if (!signal.aborted) $('view-list').classList.remove('busy');
  }
}

function setPlace(p, remember) {
  state.place = p;
  $('q').value = p.gps || p.map ? '' : p.label;
  if (remember) {
    state.recents = [p, ...state.recents.filter((r) => r.label !== p.label)].slice(0, 4);
    store.set('recents', state.recents);
  }
  if (state.view === 'fav') show('list');
  load();
}

function locate() {
  if (!navigator.geolocation) { setStatus('La géolocalisation n’est pas disponible sur cet appareil. Cherche une adresse à la place.', true); return; }
  const b = $('gps'); b.disabled = true;
  setStatus('Recherche de ta position…');
  navigator.geolocation.getCurrentPosition((p) => {
    b.disabled = false;
    setPlace({ lat: p.coords.latitude, lon: p.coords.longitude, label: 'ta position', gps: true });
  }, (err) => {
    b.disabled = false;
    setStatus(err.code === 1 ? 'Localisation refusée. Autorise-la dans les réglages du navigateur, ou cherche une adresse.'
      : err.code === 3 ? 'La localisation prend trop de temps. Réessaie, ou cherche une adresse.'
      : 'Impossible de te localiser. Cherche une adresse à la place.', true);
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
}

/* ---------- Sélection et tri ---------- */
function visible() {
  return state.stations.filter((s) => priceOf(s) && daysOld(s.prices[state.fuel].maj) <= STALE_DAYS
    && !(state.noHighway && s.highway)
    && !(state.onlyOpen && openState(s.hours).open === false));
}
function sorted(arr) {
  const by = { 'moins-cher': (a, b) => priceOf(a) - priceOf(b) || a.km - b.km, proche: (a, b) => a.km - b.km,
    malin: (a, b) => totalCost(a) - totalCost(b) }[state.sort];
  return [...arr].sort(by);
}

/* ---------- Fiche station ---------- */
const STAR = '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.6 2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.05 1.1-6.5L2.6 9.45l6.5-.95z"/></svg>';
function card(s, rank) {
  const price = s.prices[state.fuel], open = openState(s.hours), old = price ? daysOld(price.maj) : 0;
  const brand = brandOf(s), fav = state.favs.some((f) => f.id === s.id);
  const ll = `${s.lat},${s.lon}`;
  const best = state.view !== 'fav' && s.id === state.best;
  const where = esc([s.address, [s.cp, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', '));
  const tags = [
    best && `<span class="tag win">${SORTS.find((x) => x.key === state.sort).best}</span>`,
    s.km != null && `<span class="tag dist">${fmtKm(s.km)}</span>`,
    open.label && `<span class="tag ${open.open ? '' : 'closed'}">${esc(open.label)}</span>`,
    s.highway && '<span class="tag dist">Autoroute</span>',
    old >= 7 && `<span class="tag old">Prix d’il y a ${old} j</span>`,
  ].filter(Boolean).join('');
  const others = FUELS.filter((f) => s.prices[f.key]).map((f) => `<tr${f.key === state.fuel ? ' class="cur"' : ''}><th scope="row">${f.label}</th><td>${dec(s.prices[f.key].p, 3)} €</td></tr>`).join('');
  return `<article class="card ${best ? 'best' : ''}" data-id="${esc(s.id)}">
    <div class="head">
      ${best ? `<div class="rank">${STAR}</div>` : rank ? `<div class="rank">${rank}</div>` : ''}
      <div class="who"><h2>${esc(brand || 'Station ' + s.city)}</h2>
        ${state.view === 'map' ? `<p>${where}</p>` : `<button type="button" class="addr" data-act="map" title="Voir sur la carte">${where}</button>`}</div>
      <div class="price">${price ? `<b>${dec(price.p, 3)}</b><span>€/L ${fuelLabel()}</span>` : `<span>Pas de ${fuelLabel()}</span>`}</div>
    </div>
    <div class="meta">${tags}</div>
    ${price && s.km != null ? `<p class="cost">Plein de ${state.litres} L, trajet compris : <b>${dec(totalCost(s), 2)} €</b></p>` : ''}
    <div class="go" role="group" aria-label="Y aller avec">
      <a href="https://waze.com/ul?ll=${ll}&amp;navigate=yes" target="_blank" rel="noopener">Waze</a>
      <a href="https://maps.apple.com/?daddr=${ll}&amp;dirflg=d" target="_blank" rel="noopener">Apple Plans</a>
      <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${ll}" target="_blank" rel="noopener">Google Maps</a>
    </div>
    <div class="acts">
      <button type="button" data-act="fav" aria-pressed="${fav}">${fav ? '♥ Favori' : '♡ Ajouter aux favoris'}</button>
      ${state.view === 'map' ? '<button type="button" data-act="close">Fermer</button>' : '<button type="button" data-act="map">Voir sur la carte</button>'}
    </div>
    <details class="detail"><summary>Tous les prix et services</summary>
      <table>${others}</table>
      ${s.shortage.length ? `<p><b>En rupture :</b> ${esc(s.shortage.join(', '))}</p>` : ''}
      ${s.services.length ? `<p>${esc(s.services.join(' · '))}</p>` : ''}
    </details>
  </article>`;
}

/* ---------- Rendu ---------- */
function render(refit) {
  sync();
  const rows = sorted(visible());
  state.best = rows[0]?.id ?? null;
  // Une fiche dépliée le reste quand les marques arrivent après coup.
  const openIds = new Set([...document.querySelectorAll('.card:has(.detail[open])')].map((c) => c.dataset.id));

  const say = (m, err) => { if (state.view !== 'fav') setStatus(m, err); };
  if (state.place) {
    $('summary').hidden = !rows.length;
    if (state.failed) {
      $('trend').hidden = true;
      say('Les prix ne répondent pas pour le moment. Vérifie ta connexion.', true);
      $('list').innerHTML = '<button type="button" class="more" data-retry>Réessayer</button>';
    } else if (rows.length) {
      const prices = rows.map(priceOf), min = Math.min(...prices), avg = prices.reduce((a, b) => a + b, 0) / prices.length;
      $('s-min').textContent = dec(min, 3) + ' €';
      $('s-avg').textContent = dec(avg, 3) + ' €';
      $('s-save-k').textContent = `Écart sur ${state.litres} L`;
      $('s-save').textContent = dec((avg - min) * state.litres, 2) + ' €';
      say([`${rows.length} station${rows.length > 1 ? 's' : ''} à moins de ${state.radius} km de ${state.place.label}`, state.note].filter(Boolean).join('. '));
      $('list').innerHTML = rows.slice(0, state.shown).map((s, i) => card(s, i + 1)).join('');
    } else {
      say(state.note);
      const filtered = state.onlyOpen || state.noHighway;
      $('list').innerHTML = `<div class="empty">Aucune station avec du <b>${fuelLabel()}</b> à moins de ${state.radius} km de ${esc(state.place.label)}.<br>
        Essaie un rayon plus grand${filtered ? ', retire un filtre' : ''} ou un autre carburant.</div>`;
    }
  } else {
    say('');
    $('list').innerHTML = '<div class="empty">Cherche une adresse ou utilise ta position pour voir les prix autour.</div>';
  }
  $('more').hidden = rows.length <= state.shown;
  renderFavs();
  renderSheet();
  for (const c of document.querySelectorAll('.card')) if (openIds.has(c.dataset.id)) c.querySelector('.detail').open = true;
  renderMap(rows, refit);
}

/* ---------- Tendance ---------- */
let trendSeq = 0;
async function loadTrend() {
  const n = ++trendSeq, el = $('trend'), { place, fuel } = state;
  if (!place) return;
  el.classList.add('busy');
  const pts = await trendAround(place, TREND_KM, fuel).catch(() => []);
  if (n !== trendSeq) return;
  el.classList.remove('busy');
  el.hidden = pts.length < 10;
  if (!el.hidden) drawTrend(el, pts, fuel);
}

function drawTrend(el, pts, fuel) {
  const W = 600, H = 120, T = 12, B = 8;
  const t0 = Date.parse(pts[0].d), t1 = Date.parse(pts.at(-1).d);
  const ps = pts.map((p) => p.p), min = Math.min(...ps), max = Math.max(...ps), span = Math.max(max - min, 0.01);
  const x = (p) => 6 + (Date.parse(p.d) - t0) / (t1 - t0) * (W - 12);
  const y = (p) => T + (max - p.p) / span * (H - T - B);
  const day = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const diff = weekChange(pts);
  const verdict = diff == null ? 'Prix moyen sur 30 jours'
    : Math.abs(diff) < 0.005 ? 'Prix stables cette semaine'
    : `Prix en ${diff < 0 ? 'baisse' : 'hausse'} de ${dec(Math.abs(diff) * 100, 1)} c/L en une semaine`;
  el.innerHTML = `<summary>${verdict}</summary>
    <p class="sub">${fuelLabel(fuel)}, moyenne des prix relevés chaque jour à ${TREND_KM} km à la ronde</p>
    <div class="plot" tabindex="0" role="img" aria-label="De ${dec(ps[0], 3)} € le ${day(pts[0].d)} à ${dec(ps.at(-1), 3)} € le ${day(pts.at(-1).d)}, minimum ${dec(min, 3)} €, maximum ${dec(max, 3)} €">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <path d="M${pts.map((p) => `${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join('L')}" vector-effect="non-scaling-stroke" /></svg>
      <i class="cross" hidden></i><i class="dot"></i><output class="tip" hidden></output>
    </div>
    <div class="axis"><span>${day(pts[0].d)} · ${dec(ps[0], 3)} €</span><span>${day(pts.at(-1).d)} · <b>${dec(ps.at(-1), 3)} €</b></span></div>
    <details class="detail"><summary>Voir les chiffres</summary><table>${[...pts].reverse().map((p) => `<tr><th scope="row">${day(p.d)}</th><td>${dec(p.p, 3)} €</td></tr>`).join('')}</table></details>`;
  const plot = el.querySelector('.plot'), cross = el.querySelector('.cross'), dot = el.querySelector('.dot'), tip = el.querySelector('.tip');
  let cur = pts.length - 1;
  const place = (i) => { dot.style.left = x(pts[i]) / W * 100 + '%'; dot.style.top = y(pts[i]) / H * 100 + '%'; };
  const hover = (i) => {
    cur = i; place(i); cross.hidden = tip.hidden = false;
    const pc = x(pts[i]) / W * 100;
    cross.style.left = pc + '%'; tip.style.left = Math.min(Math.max(pc, 12), 88) + '%';
    tip.innerHTML = `<b>${dec(pts[i].p, 3)} €</b> ${day(pts[i].d)}`;
  };
  const leave = () => { cur = pts.length - 1; place(cur); cross.hidden = tip.hidden = true; };
  plot.onpointermove = plot.onpointerdown = (e) => {
    const r = plot.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
    hover(pts.reduce((b, p, i) => (Math.abs(x(p) - px) < Math.abs(x(pts[b]) - px) ? i : b), 0));
  };
  plot.onpointerleave = plot.onblur = leave;
  plot.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); hover(Math.min(Math.max(cur + step, 0), pts.length - 1)); }
  };
  place(cur);
}

/* ---------- Carte ---------- */
const darkMq = matchMedia('(prefers-color-scheme: dark)');
let map = null, mapReady = null, mapStale = true;

function openMap() {
  mapReady ??= (async () => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/maplibre/maplibre-gl.css';
    const styled = new Promise((ok) => { css.onload = css.onerror = ok; });
    document.head.prepend(css);
    const [{ createMap }] = await Promise.all([import('./map.js'), styled]);
    map = await createMap($('map'), { dark: darkMq.matches, onSelect: select, onMove: () => { $('search-here').hidden = false; } });
    darkMq.addEventListener('change', (e) => map.setDark(e.matches).catch(() => {}));
  })().catch((e) => { mapReady = null; setStatus('La carte n’a pas pu se charger. Rouvre l’onglet pour réessayer.', true); throw e; });
  return mapReady;
}

function renderMap(rows, refit) {
  if (refit) mapStale = true;
  if (!map || state.view !== 'map') return;
  const ps = rows.map(priceOf).sort((a, b) => a - b);
  const lo = ps[Math.floor(ps.length / 4)], hi = ps[Math.floor(ps.length * 3 / 4)];
  const items = rows.map((s) => { const p = priceOf(s);
    return { id: s.id, lat: s.lat, lon: s.lon, price: dec(p, 3), best: s.id === state.best, rank: s.id === state.best ? -1 : p, tier: p <= lo ? 'low' : p >= hi ? 'high' : 'mid' }; });
  map.update(state.place, state.radius, items, mapStale);
  mapStale = false;
}

function select(id) { state.selected = id; renderSheet(); }
function renderSheet() {
  const s = state.view === 'map' && state.selected
    && (state.stations.find((x) => x.id === state.selected) || state.favStations?.find((x) => x.id === state.selected));
  $('sheet').hidden = !s;
  $('sheet').innerHTML = s ? card(s) : '';
}

/* ---------- Favoris ---------- */
async function loadFavs() {
  if (!state.favs.length) { state.favStations = []; renderFavs(); return; }
  try {
    const list = await stationsByRef(state.favs);
    state.favStations = list.map((s) => ({ ...s, brand: s.brand || state.favs.find((f) => f.id === s.id)?.brand || null }));
  } catch { state.favStations = null; setStatus('Impossible de charger les prix de tes favoris. Réessaie.', true); }
  renderFavs();
}
function renderFavs() {
  if (state.view !== 'fav') return;
  if (!state.favs.length) {
    $('favs').innerHTML = '<div class="empty">Aucun favori. Touche « Ajouter aux favoris » sur une station pour suivre son prix ici.</div>'; return;
  }
  const kept = (state.favStations || []).filter((s) => state.favs.some((f) => f.id === s.id))
    .map((s) => (state.place ? { ...s, km: haversine(state.place.lat, state.place.lon, s.lat, s.lon) } : s))
    .sort((a, b) => (priceOf(a) ?? 99) - (priceOf(b) ?? 99));
  $('favs').innerHTML = kept.map((s) => card(s)).join('');
}
function toggleFav(id) {
  const s = [...state.stations, ...(state.favStations || [])].find((x) => x.id === id);
  if (state.favs.some((f) => f.id === id)) state.favs = state.favs.filter((f) => f.id !== id);
  else if (s) state.favs.push({ id: s.id, country: s.country, prov: s.prov, brand: brandOf(s) });
  store.set('favs', state.favs);
  render(false);
}

/* ---------- Onglets ---------- */
async function show(view) {
  state.view = view;
  document.body.dataset.view = view;
  for (const v of ['list', 'map', 'fav']) $('view-' + v).hidden = v !== view;
  for (const b of document.querySelectorAll('[data-tab]')) {
    if (b.dataset.tab === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('options').open = false;
  scrollTo(0, 0);
  render(false);
  if (view === 'fav') { setStatus(''); return loadFavs(); }
  if (view === 'map') {
    try { await openMap(); } catch { return; }
    if (state.view !== 'map') return;
    map.resize(); render(false);
    if (!state.place) setStatus('Cherche une adresse, ou déplace la carte puis lance la recherche.');
  }
}

/* ---------- Recherche d'adresse ---------- */
let sugg = [], active = -1, typing = null, sctl = null;
function drawSugg(list, title) {
  sugg = list; active = -1;
  const ul = $('sugg');
  ul.innerHTML = (title && list.length ? `<li class="cap" role="presentation">${title}</li>` : '')
    + list.map((s, i) => `<li role="option" id="sg-${i}" data-i="${i}" aria-selected="false"><b>${esc(s.label)}</b><small>${esc(s.sub || '')}</small></li>`).join('');
  ul.hidden = !list.length;
  $('q').setAttribute('aria-expanded', String(!ul.hidden));
  $('q').removeAttribute('aria-activedescendant');
}
const closeSugg = () => { clearTimeout(typing); sctl?.abort(); drawSugg([]); };
async function suggest(q) {
  sctl?.abort();
  const { signal } = (sctl = new AbortController());
  try {
    const list = await searchPlaces(q, signal);
    if (!signal.aborted) drawSugg(list);
    return signal.aborted ? null : list;
  } catch { return null; }
}
function pick(i) {
  const s = sugg[i]; if (!s) return;
  closeSugg(); $('q').blur();
  setPlace({ label: s.label, sub: s.sub, lat: s.lat, lon: s.lon }, true);
}
const recents = () => { if (!$('q').value.trim()) drawSugg(state.recents, 'Recherches récentes'); };

$('q').addEventListener('focus', () => { $('q').select(); recents(); });
$('q').addEventListener('input', () => {
  clearTimeout(typing);
  const q = $('q').value.trim();
  if (q.length < 3) { sctl?.abort(); if (q) drawSugg([]); else recents(); return; }
  typing = setTimeout(() => suggest(q), 300);
});
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return closeSugg();
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step || !sugg.length) return;
  e.preventDefault();
  active = (active + step + sugg.length) % sugg.length;
  for (const li of $('sugg').querySelectorAll('[data-i]')) li.setAttribute('aria-selected', String(Number(li.dataset.i) === active));
  $('q').setAttribute('aria-activedescendant', 'sg-' + active);
});
$('sugg').addEventListener('pointerdown', (e) => e.preventDefault()); // garde le focus jusqu'au clic
$('sugg').addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) pick(Number(li.dataset.i)); });
$('q').addEventListener('blur', closeSugg);
$('search').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (active >= 0) return pick(active);
  const q = $('q').value.trim();
  if (q.length < 3) return;
  clearTimeout(typing);
  const list = await suggest(q);
  // r = 4 : résultat approximatif, on laisse choisir plutôt que d'afficher la mauvaise ville.
  if (list?.length && list[0].r < 4) pick(0);
  else if (list?.length) setStatus('Pas de résultat exact : choisis un lieu dans la liste.');
  else if (list) setStatus(`Aucun lieu trouvé pour « ${q} » en France ou en Espagne.`, true);
  else setStatus('La recherche d’adresse ne répond pas. Réessaie.', true);
});

/* ---------- Démarrage ---------- */
buildChips('fuel-chips', FUELS, 'fuel', () => { state.shown = PAGE; render(false); loadTrend(); });
buildChips('radius-chips', RADII.map((r) => ({ key: r, label: r + ' km' })), 'radius', () => load());
buildChips('sort-chips', SORTS, 'sort', () => render(false));
for (const [id, min, max] of [['litres', 5, 200], ['conso', 1, 40]]) {
  $(id).value = state[id];
  $(id).addEventListener('change', () => {
    state[id] = clamp(Number($(id).value), min, max, state[id]);
    $(id).value = state[id]; store.set(id, String(state[id])); render(false);
  });
}
for (const [id, key] of [['only-open', 'onlyOpen'], ['no-highway', 'noHighway']]) {
  $(id).checked = state[key];
  $(id).addEventListener('change', () => { state[key] = $(id).checked; store.set(key, String(state[key])); render(false); });
}
$('gps').addEventListener('click', locate);
$('more').addEventListener('click', () => { state.shown += PAGE; render(false); });
$('search-here').addEventListener('click', () => {
  const c = map.center();
  setPlace({ ...c, label: 'ce point de la carte', map: true });
});
document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
document.querySelector('main').addEventListener('click', async (e) => {
  if (e.target.closest('[data-retry]')) return load();
  const b = e.target.closest('[data-act]'); if (!b) return;
  const id = b.closest('.card').dataset.id;
  if (b.dataset.act === 'fav') toggleFav(id);
  else if (b.dataset.act === 'close') select(null);
  else {
    const s = [...state.stations, ...(state.favStations || [])].find((x) => x.id === id);
    await show('map');
    if (map && s) { select(id); map.focus(s, $('sheet').offsetHeight); }
  }
});

sync(); show('list');
// Position déjà autorisée : on affiche les prix sans clic.
navigator.permissions?.query({ name: 'geolocation' })
  .then((p) => { if (p.state === 'granted' && !state.place) locate(); }).catch(() => {});
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
