/* Sources de données : stations (France, Espagne), marques, tendance, adresses.
   Aucun accès au DOM ici. */

const FR_API = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records';
const DAILY_API = 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/prix-des-carburants-j-1/records';
const ES_API = 'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/';
const BAN_API = 'https://data.geopf.fr/geocodage/search';
const PHOTON_API = 'https://photon.komoot.io/api/';

export const FUELS = [
  { key: 'gazole', label: 'Gazole', sub: 'Diesel',   es: 'Precio Gasoleo A' },
  { key: 'e10',    label: 'E10',    sub: 'SP95-E10', es: 'Precio Gasolina 95 E10' },
  { key: 'sp95',   label: 'SP95',   sub: 'Essence',  es: 'Precio Gasolina 95 E5' },
  { key: 'sp98',   label: 'SP98',   sub: 'Essence',  es: 'Precio Gasolina 98 E5' },
  { key: 'e85',    label: 'E85',    sub: 'Éthanol',  es: 'Precio Gasolina 95 E85' },
  { key: 'gplc',   label: 'GPLc',   sub: 'GPL',      es: 'Precio Gases licuados del petróleo' },
];

// Emprise de chaque province espagnole [latMin, lonMin, latMax, lonMax] : on ne
// télécharge que celles que touche le cercle de recherche (le fichier national fait 12 Mo).
const ES_PROVINCES = {
  '01':[42.47,-3.14,43.17,-2.29], '02':[38.13,-2.77,39.39,-0.92], '03':[37.84,-1.07,38.88,0.21],
  '04':[36.69,-3.02,37.88,-1.64], '05':[40.12,-5.54,41.15,-4.31], '06':[38.01,-7.19,39.38,-4.93],
  '07':[38.69,1.28,40.03,4.29], '08':[41.18,1.38,42.27,2.78], '09':[41.55,-4.27,43.19,-2.68],
  '10':[39.11,-7.32,40.4,-5.18], '11':[36.0,-6.45,36.95,-5.14], '12':[39.72,-0.72,40.68,0.5],
  '13':[38.41,-4.99,39.48,-2.67], '14':[37.21,-5.46,38.59,-4.08], '15':[42.53,-9.29,43.75,-7.83],
  '16':[39.31,-3.1,40.47,-1.25], '17':[41.66,1.9,42.48,3.3], '18':[36.68,-4.3,38.0,-2.31],
  '19':[40.28,-3.47,41.23,-1.66], '20':[42.93,-2.56,43.38,-1.73], '21':[37.0,-7.43,38.16,-6.2],
  '22':[41.39,-0.81,42.79,0.58], '23':[37.39,-4.28,38.43,-2.54], '24':[42.06,-6.94,43.03,-4.96],
  '25':[41.35,0.37,42.85,1.87], '26':[41.96,-3.03,42.6,-1.71], '27':[42.45,-7.95,43.71,-7.0],
  '28':[40.0,-4.5,41.15,-3.09], '29':[36.31,-5.36,37.29,-3.86], '30':[37.37,-1.99,38.64,-0.69],
  '31':[41.91,-2.42,43.33,-0.92], '32':[41.81,-8.27,42.53,-6.96], '33':[43.02,-7.17,43.63,-4.54],
  '34':[41.77,-4.99,42.91,-4.06], '35':[27.73,-15.82,29.17,-13.44], '36':[41.89,-8.9,42.81,-7.92],
  '37':[40.32,-6.84,41.26,-5.18], '38':[27.69,-18.03,28.85,-16.19], '39':[42.79,-4.63,43.51,-3.13],
  '40':[40.69,-4.72,41.46,-3.36], '41':[36.83,-6.34,38.11,-4.66], '42':[41.15,-3.21,42.05,-1.91],
  '43':[40.51,0.26,41.56,1.64], '44':[40.04,-1.67,41.24,0.23], '45':[39.36,-5.35,40.26,-2.97],
  '46':[38.72,-1.46,40.15,-0.05], '47':[41.16,-5.35,42.18,-4.09], '48':[42.97,-3.38,43.44,-2.48],
  '49':[41.15,-6.86,42.11,-5.28], '50':[41.1,-2.14,42.51,0.35], '51':[35.86,-5.36,35.91,-5.28],
  '52':[35.25,-2.97,35.32,-2.91],
};

const FR_BOUNDS = [41.2, -5.3, 51.2, 9.7];

export function haversine(a, b, c, d) {
  const R = 6371, toR = (x) => x * Math.PI / 180;
  const dLat = toR(c - a), dLon = toR(d - b);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a)) * Math.cos(toR(c)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(s));
}

function touches([la0, lo0, la1, lo1], { lat, lon }, km) {
  const la = Math.min(Math.max(lat, la0), la1), lo = Math.min(Math.max(lon, lo0), lo1);
  return haversine(lat, lon, la, lo) <= km;
}

async function getJSON(url, signal) {
  const timeout = AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  const both = signal && timeout && AbortSignal.any ? AbortSignal.any([signal, timeout]) : (signal || timeout);
  const res = await fetch(url, { signal: both });
  if (!res.ok) throw new Error(`${new URL(url).hostname} ${res.status}`);
  return res.json();
}
const qs = (o) => new URLSearchParams(o).toString();

/* ---------- Horaires ----------
   Forme commune : { auto: bool, days: [lundi … dimanche] } où chaque jour est une
   liste de plages [début, fin] en minutes, [] si fermé, null si inconnu. */

const hm = (s) => { const m = /^(\d{1,2})[.:](\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };

function range(a, b) {
  const s = hm(a); let e = hm(b);
  if (s == null || e == null) return null;
  if (e >= 1439) e = 1440;
  if (s === e) return s === 0 ? [0, 1440] : null; // « 01.00-01.00 » = non renseigné
  return [s, e];
}

export function parseHoursFR(raw, autoFlag) {
  let h = null;
  try { h = raw ? JSON.parse(raw) : null; } catch { /* illisible */ }
  const days = Array(7).fill(null);
  for (const j of [].concat(h?.jour || [])) {
    const i = Number(j['@id']) - 1;
    if (!(i >= 0 && i < 7)) continue;
    if (j['@ferme'] === '1') { days[i] = []; continue; }
    const r = [].concat(j.horaire || []).map((x) => range(x['@ouverture'], x['@fermeture'])).filter(Boolean);
    days[i] = r.length ? r : null;
  }
  return { auto: autoFlag === 'Oui' || h?.['@automate-24-24'] === '1', days };
}

export function parseHoursES(raw) {
  const L = 'LMXJVSD', days = Array(7).fill(null);
  if (!raw) return { auto: false, days };
  for (const part of raw.split(';')) {
    const m = /^\s*([LMXJVSD])(?:-([LMXJVSD]))?:\s*(.+)$/.exec(part);
    if (!m) continue;
    const r = /24H/i.test(m[3]) ? [[0, 1440]]
      : m[3].split(' y ').map((x) => { const [a, b] = x.trim().split('-'); return range(a, b); }).filter(Boolean);
    for (let i = L.indexOf(m[1]); i <= L.indexOf(m[2] || m[1]); i++) days[i] = r.length ? r : null;
  }
  // Un jour absent d'un horaire renseigné est un jour de fermeture.
  if (days.some(Boolean)) days.forEach((d, i) => { if (d === null) days[i] = []; });
  return { auto: false, days };
}

const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;

/** open vaut true, false, ou null quand les horaires ne sont pas connus. */
export function openState(hours, now = new Date()) {
  if (!hours) return { open: null, label: '' };
  if (hours.auto) return { open: true, label: '24h/24 (automate)' };
  const i = (now.getDay() + 6) % 7, t = now.getHours() * 60 + now.getMinutes();
  const today = hours.days[i], prev = hours.days[(i + 6) % 7];
  for (const [s, e] of prev || []) if (e < s && t < e) return { open: true, label: `Ouvert jusqu’à ${clock(e)}` };
  if (today === null) return { open: null, label: '' };
  for (const [s, e] of today) {
    if (s === 0 && e === 1440) return { open: true, label: 'Ouvert 24h/24' };
    if (t >= s && (t < e || e < s)) return { open: true, label: `Ouvert jusqu’à ${clock(e)}` };
  }
  const next = today.filter(([s]) => s > t).sort((a, b) => a[0] - b[0])[0];
  return { open: false, label: next ? `Fermé, ouvre à ${clock(next[0])}` : 'Fermé' };
}

/* ---------- France ---------- */

const FR_SELECT = ['id', 'cp', 'pop', 'adresse', 'ville', 'horaires', 'geom', 'services_service',
  'horaires_automate_24_24', 'carburants_rupture_temporaire',
  ...FUELS.flatMap((f) => [f.key + '_prix', f.key + '_maj'])].join(',');

// Le flux étiquette l'heure française « +00:00 » : on retire ce faux fuseau.
const localDate = (iso) => (iso ? new Date(iso.replace(/([+-]\d\d:\d\d|Z)$/, '')).getTime() : null);

const titleCase = (s) => (s || '').trim().toLowerCase()
  .replace(/(^|[\s\-'’(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const tidy = (s) => (s && s === s.toUpperCase() ? titleCase(s) : (s || '').trim());

function fromFR(r) {
  if (r.geom?.lat == null) return null;
  const prices = {};
  for (const f of FUELS) {
    const p = Number(r[f.key + '_prix']);
    if (p > 0) prices[f.key] = { p, maj: localDate(r[f.key + '_maj']) };
  }
  return {
    id: 'FR-' + r.id, country: 'FR', lat: r.geom.lat, lon: r.geom.lon,
    brand: null, address: tidy(r.adresse), city: tidy(r.ville), cp: r.cp || '',
    highway: r.pop === 'A', prices, hours: parseHoursFR(r.horaires, r.horaires_automate_24_24),
    services: r.services_service || [],
    shortage: (r.carburants_rupture_temporaire || '').split(';').filter(Boolean),
  };
}

const frPoint = ({ lat, lon }) => `geom'POINT(${lon} ${lat})'`;

async function stationsFR(where, signal) {
  // 100 lignes au plus par appel. La route « exports », sans cette limite, a
  // cessé de répondre le 27/12/2026 alors que celle-ci fonctionnait.
  const page = (offset) => getJSON(`${FR_API}?${qs({ where, select: FR_SELECT, order_by: 'id', limit: 100, offset })}`, signal);
  const first = await page(0);
  const offsets = [];
  for (let o = 100; o < first.total_count; o += 100) offsets.push(o);
  const rest = await Promise.all(offsets.map(page));
  return [first, ...rest].flatMap((d) => d.results).map(fromFR).filter(Boolean);
}

/* ---------- Espagne ---------- */

const esNum = (v) => (v && String(v).trim() ? Number(String(v).replace(',', '.')) : null);
const esCache = new Map(); // province -> { ts, list }

function fromES(r, prov) {
  const lat = esNum(r['Latitud']), lon = esNum(r['Longitud (WGS84)']);
  // « R » = vente réservée (coopératives) : inutile pour un particulier.
  if (lat == null || lon == null || r['Tipo Venta'] === 'R') return null;
  const prices = {};
  for (const f of FUELS) { const p = esNum(r[f.es]); if (p > 0) prices[f.key] = { p, maj: null }; }
  const brand = (r['Rótulo'] || '').trim();
  return {
    id: 'ES-' + r['IDEESS'], country: 'ES', prov, lat, lon,
    brand: !brand || /^(n[ºo°]|sin r[oó]tulo)/i.test(brand) ? null : tidy(brand),
    address: tidy(r['Dirección']), city: tidy(r['Municipio']), cp: r['C.P.'] || '',
    highway: /^autopista/i.test(r['Dirección'] || ''), prices, hours: parseHoursES(r['Horario']),
    services: [], shortage: [],
  };
}

async function provinceES(prov, signal) {
  const hit = esCache.get(prov);
  if (hit && Date.now() - hit.ts < 30 * 60e3) return hit.list;
  const d = await getJSON(ES_API + prov, signal);
  const list = (d.ListaEESSPrecio || []).map((r) => fromES(r, prov)).filter(Boolean);
  esCache.set(prov, { ts: Date.now(), list });
  return list;
}

/* ---------- Recherche ---------- */

/** Stations des deux pays autour d'un point : près de la frontière, on compare. */
export async function stationsAround(place, km, signal) {
  const provs = Object.keys(ES_PROVINCES).filter((p) => touches(ES_PROVINCES[p], place, km));
  const jobs = provs.map((p) => provinceES(p, signal));
  if (touches(FR_BOUNDS, place, km)) {
    jobs.push(stationsFR(`within_distance(geom, ${frPoint(place)}, ${km}km)`, signal));
  }
  if (!jobs.length) return { covered: false, partial: false, list: [] };
  const done = await Promise.allSettled(jobs);
  const ok = done.filter((d) => d.status === 'fulfilled');
  if (!ok.length) throw done[0].reason;
  const list = ok.flatMap((d) => d.value)
    .map((s) => ({ ...s, km: haversine(place.lat, place.lon, s.lat, s.lon) }))
    .filter((s) => s.km <= km);
  return { covered: true, partial: ok.length < done.length, list };
}

/** Recharge les favoris ; ceux qui ne répondent pas sont simplement absents. */
export async function stationsByRef(refs) {
  const fr = refs.filter((r) => r.country === 'FR').map((r) => Number(r.id.slice(3))).filter(Number.isInteger);
  const provs = [...new Set(refs.filter((r) => r.country === 'ES').map((r) => r.prov))].filter((p) => p in ES_PROVINCES);
  const ids = new Set(refs.map((r) => r.id));
  const jobs = provs.map((p) => provinceES(p));
  if (fr.length) jobs.push(stationsFR(`id in (${fr.join(',')})`));
  const done = await Promise.allSettled(jobs);
  if (jobs.length && done.every((d) => d.status === 'rejected')) throw done[0].reason;
  return done.flatMap((d) => (d.status === 'fulfilled' ? d.value : [])).filter((s) => ids.has(s.id));
}

const isoDay = (daysBack) => new Date(Date.now() - daysBack * 864e5).toISOString().slice(0, 10);

/** Marques (absentes du flux officiel) : Map id -> marque. */
export async function brandsAround(place, km, signal) {
  const d = await getJSON(`${DAILY_API}?${qs({
    where: `within_distance(geo_point, ${frPoint(place)}, ${km + 1}km) and update >= date'${isoDay(60)}' and brand is not null`,
    select: 'count(*) as c', group_by: 'id,brand', limit: 5000,
  })}`, signal);
  return new Map(d.results.map((r) => ['FR-' + r.id, r.brand]));
}

/** Prix moyen relevé chaque jour : [{ d: 'AAAA-MM-JJ', p }] sur 30 jours. */
export async function trendAround(place, km, fuel, signal) {
  const d = await getJSON(`${DAILY_API}?${qs({
    where: `within_distance(geo_point, ${frPoint(place)}, ${km}km) and update >= date'${isoDay(30)}' and price_${fuel} is not null`,
    select: `avg(price_${fuel}) as p,count(*) as c`,
    group_by: "date_format(update,'yyyy-MM-dd') as d", limit: 60,
  })}`, signal);
  return d.results.filter((r) => r.p && r.c >= 3).sort((a, b) => (a.d < b.d ? -1 : 1));
}

/** Écart entre les 7 derniers jours et les 7 précédents, en €/L (null si trop peu de relevés). */
export function weekChange(points) {
  if (points.length < 10) return null;
  const last = Date.parse(points.at(-1).d);
  const mean = (from, to) => {
    const v = points.filter((x) => { const a = (last - Date.parse(x.d)) / 864e5; return a >= from && a < to; });
    return v.length >= 3 ? v.reduce((s, x) => s + x.p, 0) / v.length : null;
  };
  const now = mean(0, 7), before = mean(7, 14);
  return now == null || before == null ? null : now - before;
}

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Suggestions d'adresses et de lieux : Base Adresse Nationale + OpenStreetMap (Photon). */
export async function searchPlaces(q, signal) {
  const [ban, osm] = await Promise.allSettled([
    getJSON(`${BAN_API}?${qs({ q, limit: 4, autocomplete: 1 })}`, signal),
    getJSON(`${PHOTON_API}?${qs({ q, limit: 8, lang: 'fr' })}`, signal),
  ]);
  if (ban.status === 'rejected' && osm.status === 'rejected') throw ban.reason;
  const a = (ban.value?.features || []).map((f) => ({
    label: f.properties.label, sub: f.properties.context || 'France', score: f.properties.score,
    town: f.properties.type === 'municipality',
    lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
  }));
  const b = (osm.value?.features || []).filter((f) => ['FR', 'ES'].includes(f.properties.countrycode)
      && f.properties.osm_key !== 'emergency').map((f) => {
    const p = f.properties;
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
    return {
      label: [name, p.city !== name && p.city].filter(Boolean).join(', '),
      town: p.osm_key === 'place' && p.type === 'city',
      sub: [p.postcode, p.county || p.state, p.country].filter(Boolean).join(' · '),
      lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
    };
  }).filter((x) => x.label);
  // La BAN rapproche n'importe quoi (« girona » -> « Giron ») : on ne la met en tête
  // que si chaque mot tapé se retrouve dans son résultat.
  const words = (t) => plain(t).split(/[^a-z0-9]+/).filter(Boolean);
  const exact = (x) => { const w = words(x.label); return words(q).every((t) => w.some((y) => y.startsWith(t))); };
  const rank = (x) => (x.score != null ? (exact(x) ? (x.town ? 0 : 2) : 4) : (x.town ? 1 : 3));
  const all = [...a, ...b].map((x) => ({ ...x, r: rank(x) })).sort((x, y) => x.r - y.r);
  const out = [];
  for (const x of all) {
    const dup = (y) => { const km = haversine(x.lat, x.lon, y.lat, y.lon);
      return km < 0.3 || (km < 30 && plain(x.label) === plain(y.label)); };
    if (!out.some(dup)) out.push(x);
  }
  return out.slice(0, 6);
}
