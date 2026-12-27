/* Carte MapLibre : chargée seulement à la première ouverture de l'onglet. */
import * as maplibregl from './vendor/maplibre/maplibre-gl.mjs';

const STYLE = { light: 'https://tiles.openfreemap.org/styles/liberty', dark: 'https://tiles.openfreemap.org/styles/dark' };
const TIERS = { low: '#0a7a41', mid: '#8a5a00', high: '#b3372b' };
const EMPTY = { type: 'FeatureCollection', features: [] };

async function loadStyle(dark) {
  const res = await fetch(dark ? STYLE.dark : STYLE.light);
  if (!res.ok) throw new Error('style ' + res.status);
  // Noms de lieux en français plutôt qu'en anglais.
  const style = JSON.parse((await res.text()).replaceAll('"name_en"', '"name:fr"'));
  if (dark) style.layers.forEach(lighten);
  return style;
}

/** Le style sombre d'origine est presque noir : routes et noms y sont illisibles au volant. */
function lighten(l) {
  const p = (l.paint ??= {});
  if (l.type === 'background') p['background-color'] = '#17211d';
  else if (/^water/.test(l.id) && l.type !== 'symbol') p[l.type + '-color'] = '#12303d';
  else if (/^land/.test(l.id)) p['fill-color'] = '#1b2923';
  else if (l.id === 'building') Object.assign(p, { 'fill-color': '#1e2a25', 'fill-outline-color': '#2a3832' });
  else if (l.type === 'line' && /^highway/.test(l.id)) p['line-color'] = /motorway/.test(l.id) ? '#63776d' : /major/.test(l.id) ? '#4a5b53' : '#34443c';
  else if (l.type === 'symbol') Object.assign(p, { 'text-color': '#b4c5bc', 'text-halo-color': '#101815' });
}

/** Étiquette arrondie étirable, avec une pointe vers la station. */
function pill(color, ring) {
  const r = 2, w = 44 * r, h = 30 * r, body = 24 * r, rad = 8 * r;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.beginPath();
  g.moveTo(rad, r); g.arcTo(w - r, r, w - r, body, rad); g.arcTo(w - r, body, r, body, rad);
  g.lineTo(w / 2 + 5 * r, body); g.lineTo(w / 2, h - r); g.lineTo(w / 2 - 5 * r, body);
  g.arcTo(r, body, r, r, rad); g.arcTo(r, r, w, r, rad); g.closePath();
  g.fillStyle = color; g.fill(); g.lineWidth = 1.5 * r; g.strokeStyle = ring; g.stroke();
  return [g.getImageData(0, 0, w, h), {
    pixelRatio: r,
    stretchX: [[10 * r, 15 * r], [29 * r, 34 * r]],
    content: [6 * r, 3 * r, 38 * r, 22 * r],
  }];
}

/** Étoile jaune posée sur l'étiquette de la meilleure station. */
function star() {
  const r = 2, n = 26 * r, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  g.translate(n / 2, n / 2); g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, d = (i % 2 ? 5 : 11) * r;
    g.lineTo(d * Math.cos(a), d * Math.sin(a));
  }
  g.closePath(); g.lineJoin = 'round';
  g.lineWidth = 3 * r; g.strokeStyle = '#3d2c00'; g.stroke();
  g.fillStyle = '#ffd02e'; g.fill();
  return [g.getImageData(0, 0, n, n), { pixelRatio: r }];
}

function circle({ lat, lon }, km) {
  const pts = [];
  for (let i = 0; i <= 72; i++) {
    const a = i / 72 * 2 * Math.PI;
    pts.push([lon + km / (111.32 * Math.cos(lat * Math.PI / 180)) * Math.cos(a), lat + km / 110.57 * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } };
}

export async function createMap(el, { dark, onSelect, onMove }) {
  let zone = EMPTY, points = EMPTY, box = null;
  const map = new maplibregl.Map({
    container: el, style: await loadStyle(dark), center: [2.4, 45.4], zoom: 4.6,
    attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 0,
    locale: { 'NavigationControl.ZoomIn': 'Zoomer', 'NavigationControl.ZoomOut': 'Dézoomer' },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  map.on('style.load', () => {
    for (const [k, col] of Object.entries(TIERS)) {
      if (!map.hasImage('pill-' + k)) map.addImage('pill-' + k, ...pill(col, '#ffffff'));
    }
    if (!map.hasImage('best-star')) map.addImage('best-star', ...star()); // « star » existe déjà dans le fond de carte
    map.addSource('zone', { type: 'geojson', data: zone });
    map.addSource('stations', { type: 'geojson', data: points });
    map.addLayer({ id: 'zone', type: 'line', source: 'zone',
      paint: { 'line-color': '#2bb673', 'line-width': 2, 'line-dasharray': [2, 2] } });
    // Point de recherche, sous les prix pour ne jamais en cacher un.
    map.addLayer({ id: 'here', type: 'circle', source: 'zone', filter: ['==', ['geometry-type'], 'Point'], paint: {
      'circle-radius': 8, 'circle-color': '#1a73e8', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' } });
    // Un point pour chaque station ; l'étiquette ne s'affiche que s'il y a la place.
    map.addLayer({ id: 'dots', type: 'circle', source: 'stations', paint: {
      'circle-radius': 5, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#ffffff',
      'circle-color': ['match', ['get', 'tier'], 'low', TIERS.low, 'high', TIERS.high, TIERS.mid] } });
    map.addLayer({ id: 'pills', type: 'symbol', source: 'stations', layout: {
      'icon-image': ['concat', 'pill-', ['get', 'tier']], 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 2, 1, 2],
      'icon-anchor': 'bottom', 'text-anchor': 'bottom', 'text-offset': [0, -0.75],
      'text-field': ['get', 'price'], 'text-font': ['Noto Sans Bold'], 'text-size': 13,
      'symbol-sort-key': ['get', 'rank'], 'icon-padding': 1, 'text-padding': 1,
    }, paint: { 'text-color': '#ffffff' } });
    map.addLayer({ id: 'best', type: 'symbol', source: 'stations', filter: ['get', 'best'], layout: {
      'icon-image': 'best-star', 'icon-offset': [0, -40], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  });

  map.on('click', (e) => {
    const p = e.point, r = 14;
    const hits = map.getLayer('pills') ? map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['best', 'pills', 'dots'] }) : [];
    onSelect(hits[0]?.properties.id ?? null);
  });
  for (const l of ['pills', 'dots']) {
    map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
  }
  map.on('moveend', (e) => { if (e.originalEvent) onMove(); });

  const push = () => { map.getSource('zone')?.setData(zone); map.getSource('stations')?.setData(points); };
  const fit = (animate) => { if (box) map.fitBounds(box, { padding: 28, animate }); };

  return {
    /** items : [{ id, lat, lon, price, tier, rank }] */
    update(place, km, items, refit) {
      zone = place ? { type: 'FeatureCollection', features: [circle(place, km),
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [place.lon, place.lat] } }] } : EMPTY;
      points = { type: 'FeatureCollection', features: items.map(({ lat, lon, ...properties }) => (
        { type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lon, lat] } })) };
      push();
      if (!place) return;
      const ring = zone.features[0].geometry.coordinates[0];
      box = [[Math.min(...ring.map((c) => c[0])), Math.min(...ring.map((c) => c[1]))],
        [Math.max(...ring.map((c) => c[0])), Math.max(...ring.map((c) => c[1]))]];
      if (refit) fit(false);
    },
    /** covered : hauteur masquée en bas par la fiche, pour centrer dans ce qui reste visible. */
    focus(s, covered = 0) {
      map.easeTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 14), offset: [0, -covered / 2 + 20], duration: 0 });
    },
    center() { const c = map.getCenter(); return { lat: c.lat, lon: c.lng }; },
    resize() { map.resize(); },
    async setDark(d) { map.setStyle(await loadStyle(d), { diff: false }); },
    raw: map,
  };
}
