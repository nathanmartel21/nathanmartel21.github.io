/* Blackjack table — UI + game flow. Depends on engine.js (window.BJ). */
'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const G = { guest: new URLSearchParams(location.search).get('table'), net: null, pid: null, waits: new Map(), cards: new Map(), seq: 0 };
  const B = window.BJ;
  const stage = $('#stage');
  const cardLayer = $('#cardLayer'), chipLayer = $('#chipLayer'), toastLayer = $('#toasts');

  // ================================================================ settings / storage
  const DEFAULTS = {
    decks: 6, penetration: 0.75, h17: false, hole: 'enhc', bjPays: '3:2',
    doubleOn: 'any', das: true, maxHands: 4, resplitAces: false, hitSplitAces: false,
    splitByValue: true, surrender: 'none', insurance: true, charlie: 0, burn: 5,
    minBet: 5, maxBet: 1000,
    algo: 'crypto', speed: 1, showCount: false, showHint: false, sound: true, voice: false,
    dealerEvery: 3,
  };
  const LS = { settings: 'bj.v2.settings', players: 'bj.v1.players', seats: 'bj.v1.seats', history: 'bj.v1.history' };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  const S = {
    settings: Object.assign({}, DEFAULTS, load(LS.settings, {})),
    players: load(LS.players, null),
    seats: [],
    phase: 'boot', chip: 25, activeSeat: -1, turn: null,
    shoe: [], pos: 0, cutAt: Infinity, cutReached: false, discards: [], rc: 0, total: 0,
    dealer: { cards: [], els: [] },
    current: null, history: load(LS.history, []), shoeNo: 0, log: [],
    ctx: null, busy: false,
  };
  if (!Array.isArray(S.players) || !S.players.length) {
    S.players = [
      mkPlayer('Vous', 1000, false),
      mkPlayer('Marius', 1500, true),
      mkPlayer('Inès', 800, true),
    ];
  }
  const savedSeats = load(LS.seats, null);
  for (let i = 0; i < 7; i++) S.seats.push(mkSeat(savedSeats ? savedSeats[i] : [null, S.players[1].id, null, S.players[0].id, null, S.players[2].id, null][i]));
  if (G.guest) { S.players = []; S.seats.forEach(s => (s.pid = null)); }
  S.players.forEach(p => { if (p.remote) S.seats.forEach(s => { if (s.pid === p.id) s.pid = null; }); });
  S.seats.forEach(s => { if (s.pid && !S.players.find(p => p.id === s.pid)) s.pid = null; });

  function mkPlayer(name, bank, bot) {
    return { id: B.randHex(6), name, bank, bot, stats: { hands: 0, w: 0, l: 0, p: 0, bj: 0, net: 0, start: bank } };
  }
  function mkSeat(pid) { return { pid: pid || null, bet: 0, ins: 0, hands: [], last: null, lost: 0 }; }
  const player = seat => S.players.find(p => p.id === seat.pid);
  const saveSettings = () => G.guest || store(LS.settings, S.settings);
  /** Persist bankrolls; chips currently on the table are counted back so a reload never loses money. */
  function savePlayers() {
    if (G.guest) return;
    const onTable = {};
    S.seats.forEach(s => {
      if (!s.pid) return;
      let t = s.ins + (s.hands.length ? s.hands.reduce((a, h) => a + (h.settled ? 0 : h.bet), 0) : s.bet);
      onTable[s.pid] = (onTable[s.pid] || 0) + t;
    });
    store(LS.players, S.players.map(p => Object.assign({}, p, { bank: p.bank + (onTable[p.id] || 0) })));
    store(LS.seats, S.seats.map(s => s.pid));
  }

  // ================================================================ utils
  const sp = () => S.settings.speed;
  const wait = ms => new Promise(r => setTimeout(r, ms * sp()));
  const floorHalf = x => Math.floor(x * 2 + 1e-9) / 2;
  const fmt = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' €';
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const bjMult = () => ({ '3:2': 1.5, '6:5': 1.2, '1:1': 1 })[S.settings.bjPays];
  const enhc = () => S.settings.hole !== 'peek';
  function tween(ms, fn) {
    const d = Math.max(16, ms * sp());
    return new Promise(res => {
      const t0 = performance.now();
      const step = now => {
        const t = Math.min(1, (now - t0) / d);
        fn(ease(t), t);
        t < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
  }
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function log(msg) { S.log.push({ t: new Date(), msg }); if (S.log.length > 400) S.log.shift(); }

  // ================================================================ geometry
  const W = 72, H = 101;
  const SHOE = { x: 1072, y: 214 }, DISCARD = { x: 130, y: 208 }, TRAY = { x: 640, y: 174 };
  const DEALER_Y = 292;
  const SEATS = [];
  (function computeSeats() {
    const C = { x: 640, y: 150 }, rx = 482, ry = 468, focus = { x: 640, y: 210 };
    for (let i = 0; i < 7; i++) {
      const th = (22 + i * (136 / 6)) * Math.PI / 180;
      const P = { x: C.x + rx * Math.cos(th), y: C.y + ry * Math.sin(th) };
      const dx = focus.x - P.x, dy = focus.y - P.y, L = Math.hypot(dx, dy);
      const inn = { x: dx / L, y: dy / L }, tg = { x: -inn.y, y: inn.x };
      const at = (a, b) => ({ x: P.x + inn.x * a + tg.x * b, y: P.y + inn.y * a + tg.y * b });
      SEATS.push({
        P, inn, tg,
        anchor: at(104, 0),
        ins: at(62, 58),
        label: at(-74, 0),
        rot: Math.atan2(inn.x, -inn.y) * 180 / Math.PI * 0.35,
      });
    }
  })();
  function handCardPos(i, hi, j, k) {
    const g = SEATS[i], seat = S.seats[i];
    const n = k ?? seat.hands.length;
    const sc = n > 2 ? .86 : 1;
    const dx = ((n - 1) / 2 - hi) * 86 * sc;
    return { x: g.anchor.x + dx + j * 15 * sc, y: g.anchor.y - j * 20 * sc, rot: g.rot, sc };
  }
  function handChipPos(i, hi, k) {
    const g = SEATS[i];
    const n = k ?? S.seats[i].hands.length;
    if (n <= 1) return { x: g.P.x, y: g.P.y };
    const c = handCardPos(i, hi, 0, n);
    return { x: c.x, y: g.P.y + 4 };
  }
  const dealerCardPos = (j, n) => ({ x: 640 - (n - 1) * 23 + j * 46, y: DEALER_Y, rot: 0, sc: 1 });

  // ================================================================ sound + voice
  let actx = null;
  function audio() {
    if (!S.settings.sound) return null;
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function noise(dur, freq, q, gain, delay = 0) {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); // audio texture only, not game randomness
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = a.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(a.destination); src.start(a.currentTime + delay);
  }
  function click(freq, delay, gain = .12) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(); o.type = 'triangle'; o.frequency.value = freq;
    const t = a.currentTime + delay; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + .05);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + .06);
  }
  const sfx = {
    card: () => noise(.07, 2600, .8, .55),
    flip: () => noise(.045, 4200, 1.2, .35),
    chip: () => { click(2900, 0); click(3500, .035, .09); click(3100, .07, .06); },
    riffle: () => { for (let i = 0; i < 26; i++) noise(.018, 3200 + (i % 5) * 200, 1.5, .25, i * .028); },
    bust: () => { click(220, 0, .15); click(170, .09, .12); },
    win: () => { click(1320, 0, .08); click(1760, .08, .08); click(2200, .16, .07); },
  };
  let G3 = null; // 3D scene (scene.js); stays null without WebGL and the flat table is used
  let lastSay = null;
  function say(text, ms = 2600) {
    if (G.net && !G.guest) G.net.all({ t: 'say', text, ms });
    const b = $('#bubble'); b.textContent = text; b.hidden = false;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    if (G3) G3.talk(Math.min(ms, 350 + text.length * 55));
    clearTimeout(lastSay); lastSay = setTimeout(() => (b.hidden = true), ms * Math.max(1, sp()));
    if (S.settings.voice && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; u.rate = 1.05;
      const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('fr')); if (v) u.voice = v;
      speechSynthesis.speak(u);
    }
  }
  function toast(x, y, text, cls = 'info') {
    if (G.net && !G.guest) G.net.all({ t: 'toast', x, y, text, cls });
    if (G3) ({ x, y } = G3.project(x, y));
    const t = el('div', 'toast ' + cls, esc(text)); t.style.left = x + 'px'; t.style.top = y + 'px';
    toastLayer.appendChild(t); setTimeout(() => t.remove(), 2000);
  }

  // ================================================================ dealer (photo + arms)
  const DEALER_NAMES = ['Camille', 'Sacha', 'Alex', 'Dominique', 'Charlie', 'Morgan', 'Lou', 'Noa', 'Eden', 'Andrea', 'Claude', 'Maxime', 'Ange', 'Jordan', 'Loïc', 'Elie'];
  /** The face comes from thispersondoesnotexist (a new StyleGAN face per request, no CORS).
   * The same image is reused — blurred and zoomed on a cheek — as the skin texture of the
   * dealer's hands, so the hands always match the face. */
  function loadDealerPhoto() {
    if (G3) return;
    const img = $('#dealerImg');
    img.onload = () => {
      const s = document.getElementById('skinImg');
      if (s && img.src.startsWith('https:')) s.setAttribute('href', img.src);
    };
    img.onerror = () => {
      img.onerror = null;
      img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#3a3a3a"/><circle cx="50" cy="44" r="22" fill="#c99a78"/><path d="M26 40 Q50 6 74 40 Q70 24 50 22 Q30 24 26 40" fill="#2a1a10"/></svg>');
    };
    img.src = 'https://thispersondoesnotexist.com/random-person.jpeg?' + B.randHex(6);
  }
  async function changeDealer(first) {
    const d = $('#dealer');
    if (!first) { d.classList.add('away'); armsVisible(false); await wait(650); }
    const name = B.pick(DEALER_NAMES);
    $('#dealerName').textContent = name;
    S.dealerName = name; S.shoesWithDealer = 0;
    const si = document.getElementById('skinImg'); if (si) si.removeAttribute('href');
    $('#dealerPlate').textContent = name;
    if (G3 && !first) await G3.dealer((G3.index + 1) % G3.count).catch(() => {});
    loadDealerPhoto();
    await wait(first ? 0 : 400);
    d.classList.remove('away'); armsVisible(true);
    say(first ? `Bonsoir, je suis ${name}, bienvenue à la table.` : `Changement de croupier. Bonsoir, je suis ${name}.`);
    log(`Croupier : ${name}`);
  }

  const ARM = { L1: 185, L2: 195 };
  const arms = {
    L: { sx: 580, sy: 134, hx: 590, hy: 246, rest: { x: 590, y: 246 }, side: -1 },
    R: { sx: 700, sy: 134, hx: 690, hy: 246, rest: { x: 690, y: 246 }, side: 1 },
  };
  function buildArms() {
    const svg = $('#arms');
    // skin pattern: tile origin at (-200,-200); the face image is placed so its left cheek
    // (≈36 %, 62 % in the aligned StyleGAN portrait) lands under the palm
    const defs = `<defs><filter id="skinBlur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
      <pattern id="skinPat" patternUnits="userSpaceOnUse" x="-200" y="-200" width="400" height="400">
        <rect width="400" height="400" fill="#c99a78"/>
        <image id="skinImg" x="${228 - 0.36 * 760}" y="${200 - 0.62 * 760}" width="760" height="760" preserveAspectRatio="none" filter="url(#skinBlur)"/>
      </pattern></defs>`;
    svg.innerHTML = defs + ['L', 'R'].map(s => `
      <g id="arm${s}" class="arm">
        <line class="ua o" stroke="#8d8c86" stroke-width="35" stroke-linecap="round"/>
        <line class="ua" stroke="#efeee8" stroke-width="31" stroke-linecap="round"/>
        <line class="fa o" stroke="#8d8c86" stroke-width="29" stroke-linecap="round"/>
        <line class="fa" stroke="#f7f6f2" stroke-width="25" stroke-linecap="round"/>
        <line class="fold" stroke="rgba(0,0,0,.12)" stroke-width="3" stroke-linecap="round"/>
        <g class="hand">
          <g transform="scale(1,${s === 'R' ? -1 : 1})">
            <ellipse class="palm" cx="27" cy="-12" rx="10" ry="5.5" transform="rotate(-28 27 -12)" fill="url(#skinPat)" stroke="rgba(0,0,0,.28)"/>
            <path class="palm" d="M6 -12 Q 24 -16 36 -11 Q 50 -9 52 -3 Q 53 3 50 7 Q 40 13 24 12 Q 8 12 6 6 Z" fill="url(#skinPat)" stroke="rgba(0,0,0,.28)"/>
            <path d="M36 -6 L50 -4 M37 0 L51 1 M36 5 L48 6" stroke="rgba(0,0,0,.18)" stroke-width="1.2" fill="none"/>
            <rect x="-2" y="-14" width="10" height="28" rx="3" fill="#e9e8e2" stroke="#8d8c86"/>
            <circle cx="3" cy="0" r="2.2" fill="#c9a44a"/>
          </g>
        </g>
      </g>`).join('');
    const di = $('#dealerImg'); if (di.complete && di.src.startsWith('https:')) document.getElementById('skinImg').setAttribute('href', di.src);
    drawArm('L'); drawArm('R');
  }
  function armsVisible(v) { $('#arms').style.opacity = v ? 1 : 0; $('#sceneFront').style.opacity = v ? 1 : 0; }
  function drawArm(s) {
    const a = arms[s], g = document.getElementById('arm' + s); if (!g) return;
    let dx = a.hx - a.sx, dy = a.hy - a.sy;
    let d = Math.hypot(dx, dy);
    const maxR = ARM.L1 + ARM.L2 - 1, minR = Math.abs(ARM.L1 - ARM.L2) + 40;
    const ang = Math.atan2(dy, dx);
    d = Math.max(minR, Math.min(maxR, d));
    const hx = a.sx + Math.cos(ang) * d, hy = a.sy + Math.sin(ang) * d;
    const b = Math.acos(Math.max(-1, Math.min(1, (ARM.L1 * ARM.L1 + d * d - ARM.L2 * ARM.L2) / (2 * ARM.L1 * d))));
    const e1 = { x: a.sx + ARM.L1 * Math.cos(ang + b), y: a.sy + ARM.L1 * Math.sin(ang + b) };
    const e2 = { x: a.sx + ARM.L1 * Math.cos(ang - b), y: a.sy + ARM.L1 * Math.sin(ang - b) };
    const score = e => e.y + e.x * a.side * .35; // elbows out and down, like a real dealer
    const E0 = score(e1) > score(e2) ? e1 : e2;
    // seen from the players' side the upper arm is foreshortened: keep only part of the bend
    const mx = (a.sx + hx) / 2, my = (a.sy + hy) / 2;
    const E = { x: mx + (E0.x - mx) * .38 + a.side * 10, y: my + (E0.y - my) * .38 + 8 };
    const set = (sel, x1, y1, x2, y2) => g.querySelectorAll(sel).forEach(l => { l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2); });
    const fx = hx - (hx - E.x) * .12, fy = hy - (hy - E.y) * .12;
    set('.ua', a.sx, a.sy, E.x, E.y);
    set('.fa', E.x, E.y, fx, fy);
    set('.fold', E.x + (fx - E.x) * .15, E.y + (fy - E.y) * .15, E.x + (fx - E.x) * .4, E.y + (fy - E.y) * .4);
    const fa = Math.atan2(hy - E.y, hx - E.x) * 180 / Math.PI;
    g.querySelector('.hand').setAttribute('transform', `translate(${fx},${fy}) rotate(${fa})`);
  }
  /** Put the hand so its fingertips hold the point (x,y). */
  function handTo(s, x, y, carry) {
    if (G3) { G3.hand(s, x, y, carry); return; }
    const a = arms[s];
    const dx = x - a.sx, dy = y - a.sy, L = Math.hypot(dx, dy) || 1;
    const back = 40; // wrist sits behind what the fingers touch
    a.hx = x - dx / L * back; a.hy = y - dy / L * back;
    drawArm(s);
  }
  function handAt(s) { if (G3) return G3.handAt(s); const a = arms[s]; const dx = a.hx - a.sx, dy = a.hy - a.sy, L = Math.hypot(dx, dy) || 1; return { x: a.hx + dx / L * 40, y: a.hy + dy / L * 40 }; }
  async function moveHand(s, x, y, ms = 220) {
    const p = handAt(s);
    await tween(ms, e => handTo(s, lerp(p.x, x, e), lerp(p.y, y, e)));
  }
  async function restHands() {
    const l = handAt('L'), r = handAt('R');
    await tween(340, e => {
      handTo('L', lerp(l.x, arms.L.rest.x, e), lerp(l.y, arms.L.rest.y, e));
      handTo('R', lerp(r.x, arms.R.rest.x, e), lerp(r.y, arms.R.rest.y, e));
    });
  }
  const sideFor = x => (x < 640 ? 'L' : 'R');

  // ================================================================ cards (DOM)
  const PIPS = {
    2: [[50, 18], [50, 82, 1]], 3: [[50, 18], [50, 50], [50, 82, 1]],
    4: [[30, 18], [70, 18], [30, 82, 1], [70, 82, 1]],
    5: [[30, 18], [70, 18], [50, 50], [30, 82, 1], [70, 82, 1]],
    6: [[30, 18], [70, 18], [30, 50], [70, 50], [30, 82, 1], [70, 82, 1]],
    7: [[30, 18], [70, 18], [50, 34], [30, 50], [70, 50], [30, 82, 1], [70, 82, 1]],
    8: [[30, 18], [70, 18], [50, 34], [30, 50], [70, 50], [50, 66, 1], [30, 82, 1], [70, 82, 1]],
    9: [[30, 18], [70, 18], [30, 39], [70, 39], [50, 50], [30, 61, 1], [70, 61, 1], [30, 82, 1], [70, 82, 1]],
    10: [[30, 18], [70, 18], [50, 29], [30, 39], [70, 39], [30, 61, 1], [70, 61, 1], [50, 71, 1], [30, 82, 1], [70, 82, 1]],
  };
  const COURT = { J: '⚔', Q: '❀', K: '♛' };
  function makeCard(code) {
    const c = el('div', 'card');
    const inner = el('div', 'card-inner');
    const front = el('div', 'face front' + (code && B.isRed(code) ? ' red' : ''));
    if (code) {
      const r = code[0], s = B.SUIT_SYM[code[1]], lab = r === 'T' ? '10' : r;
      let body = '';
      if (r === 'A') body = `<span class="pip ace ${code[1]}" style="left:50%;top:50%">${s}</span>`;
      else if ('JQK'.includes(r)) {
        const half = cls => `<div class="half ${cls}"><span class="L">${r === 'J' ? 'V' : r === 'Q' ? 'D' : 'R'}</span><span class="g">${COURT[r]}${s}</span></div>`;
        body = `<div class="court">${half('t')}${half('b')}</div>`;
      } else {
        body = PIPS[r === 'T' ? 10 : +r].map(([x, y, f]) => `<span class="pip${f ? ' flip' : ''}" style="left:${x}%;top:${y}%">${s}</span>`).join('');
      }
      const disp = 'JQK'.includes(r) ? ({ J: 'V', Q: 'D', K: 'R' })[r] : lab;
      front.innerHTML = `<div class="idx tl"><span class="r">${disp}</span><span class="s">${s}</span></div>${body}<div class="idx br"><span class="r">${disp}</span><span class="s">${s}</span></div>`;
    }
    inner.append(front, el('div', 'face back'));
    c.appendChild(inner);
    c.dataset.code = code || ''; c._id = ++G.seq;
    cardLayer.appendChild(c);
    return c;
  }
  function placeCard(c, x, y, rot = 0, sc = 1, lift = 0) {
    c._p = { x, y, rot, sc }; c._lift = lift;
    c.style.transform = `translate(${x - W / 2}px, ${y - H / 2 - lift}px) rotate(${rot}deg) scale(${sc})`;
  }
  function flip(c, up = true) { c.classList.toggle('up', up); sfx.flip(); }
  async function slideCard(c, to, ms, arm) {
    const f = c._p || { x: SHOE.x, y: SHOE.y, rot: -14, sc: 1 };
    c._to = to;
    await tween(ms, e => {
      const x = lerp(f.x, to.x, e), y = lerp(f.y, to.y, e);
      placeCard(c, x, y, lerp(f.rot, to.rot ?? 0, e) + Math.sin(e * Math.PI) * (x > f.x ? 5 : -5), lerp(f.sc, to.sc ?? 1, e), Math.sin(e * Math.PI) * 10);
      if (arm) handTo(arm, x, y, true);
    });
  }

  // ================================================================ shoe
  function draw() {
    if (S.pos >= S.shoe.length) {
      // shoe ran dry mid-round (tiny shoes, many seats): reshuffle the discards
      S.shoe = B.fisherYates(S.discards.splice(0)); S.pos = 0; S.cutAt = Infinity; S.cutReached = true;
      say('Sabot épuisé : je remélange la défausse.'); log('Sabot épuisé, défausse remélangée');
      updateShoeVisual();
    }
    const c = S.shoe[S.pos++];
    if (S.pos === S.cutAt) cutCardOut();
    updateShoeVisual();
    return c;
  }
  function cutCardOut() {
    S.cutReached = true;
    const cc = makeCard(null); cc.classList.add('cutcard');
    placeCard(cc, SHOE.x, SHOE.y, -14);
    S.cutEl = cc;
    slideCard(cc, { x: 1150, y: 300, rot: 8 }, 400);
    say('Carte de coupe ! Dernière donne avant le mélange.');
    log('Carte de coupe sortie');
  }
  const count = c => { S.rc += B.hiLo(c); updateShoeInfo(); };
  function updateShoeVisual() {
    const left = S.shoe.length - S.pos, total = S.total || 1;
    const st = document.querySelector('.shoe-stack');
    st.style.transform = `scaleX(${Math.max(0, left / total)})`;
    const cut = document.querySelector('.shoe-cut');
    cut.style.display = S.pos < S.cutAt && isFinite(S.cutAt) ? 'block' : 'none';
    cut.style.left = (26 + 90 * (S.cutAt / total)) + 'px';
    document.querySelector('.discard-stack').style.height = Math.min(62, (S.discards.length / total) * 62) + 'px';
    if (G3) { G3.setShoe(Math.max(0, left / total), S.pos < S.cutAt && isFinite(S.cutAt) ? Math.max(0, (S.shoe.length - S.cutAt) / total) : null); G3.setDiscard(Math.min(1, S.discards.length / total)); }
    updateShoeInfo();
  }
  function updateShoeInfo() {
    const left = S.shoe.length - S.pos;
    const decksLeft = Math.max(.25, left / 52);
    const tc = S.rc / decksLeft;
    const parts = [
      `Sabot n°<b>${S.shoeNo}</b>`,
      `<b>${left}</b> cartes (${(left / 52).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} jeux)`,
      `Coupe <b>${Math.round(S.settings.penetration * 100)} %</b>`,
    ];
    if (S.settings.showCount) parts.push(`Hi-Lo <b>${S.rc > 0 ? '+' : ''}${S.rc}</b> · vrai <b>${tc > 0 ? '+' : ''}${tc.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</b>`);
    if (S.current) parts.push(`<span class="hash" data-open="fair" title="Empreinte SHA-256 du sabot (engagement)">🔒 ${S.current.hash.slice(0, 12)}…</span>`);
    $('#shoeinfo').innerHTML = parts.join('<span>·</span>');
  }

  async function newShoe() {
    S.phase = 'shuffle'; setCtx('Mélange du sabot…');
    if (S.cutEl) { S.cutEl.remove(); S.cutEl = null; }
    if (S.shoeNo > 0 && S.settings.dealerEvery && ++S.shoesWithDealer >= S.settings.dealerEvery) await changeDealer(false);
    say('Mélange des cartes…');
    if (S.current) { S.history.unshift(S.current); S.history = S.history.slice(0, 6); store(LS.history, S.history); }
    const decks = S.settings.decks;
    let pre = B.freshShoe(decks);
    let steps;
    if (S.settings.algo === 'physical') { const r = B.physicalShuffle(pre); pre = r.cards; steps = r.steps; }
    else B.fisherYates(pre);
    const salt = B.randHex(16);
    const hash = await B.sha256Hex(B.commitString(salt, pre));
    S.shoe = []; S.pos = 0; S.total = pre.length; S.discards = []; S.cutAt = Infinity; S.rc = 0;
    S.shoeNo++;
    S.current = { no: S.shoeNo, date: new Date().toISOString(), decks, algo: S.settings.algo, salt, hash, pre, cut: null, cutter: null, pen: S.settings.penetration, revealed: false };
    updateShoeVisual();
    await shuffleAnimation(steps);
    const { frac, who } = await askCut();
    const idx = Math.round(frac * pre.length);
    S.current.cut = idx; S.current.cutter = who;
    S.shoe = B.cutAt(pre, idx);
    S.cutAt = Math.round(S.shoe.length * S.settings.penetration);
    S.cutReached = false;
    await loadShoeAnimation();
    updateShoeVisual();
    log(`Nouveau sabot n°${S.shoeNo} (${decks} jeux, ${S.settings.algo === 'crypto' ? 'Fisher-Yates crypto' : 'mélange physique'}), coupe par ${who} à ${idx}, empreinte ${hash.slice(0, 16)}…`);
    for (let k = 0; k < S.settings.burn; k++) await burnCard(k);
    if (S.settings.burn) await restHands();
  }

  function pileEl(x, y, n) {
    const p = el('div', 'card');
    p.innerHTML = '<div class="card-inner"><div class="face front"></div><div class="face back"></div></div>';
    const shadows = []; for (let i = 1; i <= n; i++) shadows.push(`${i * .4}px ${-i * .9}px 0 ${i % 2 ? '#e9e4d6' : '#bdb6a5'}`);
    p.querySelector('.back').style.boxShadow = shadows.join(',');
    p._pile = n; cardLayer.appendChild(p); placeCard(p, x, y, 90);
    return p;
  }
  async function shuffleAnimation(steps) {
    const cx = 640, cy = 440;
    // dealer gathers the discard rack and what remains in the shoe
    await moveHand('L', DISCARD.x + 40, DISCARD.y, 300);
    const lp = pileEl(cx - 130, cy, 14), rp = pileEl(cx + 130, cy, 14);
    document.querySelector('.discard-stack').style.height = '0px';
    document.querySelector('.shoe-stack').style.transform = 'scaleX(0)';
    await Promise.all([moveHand('L', cx - 130, cy, 300), moveHand('R', cx + 130, cy, 300)]);
    const passes = steps ? Math.min(5, steps.length) : 4;
    for (let r = 0; r < passes; r++) {
      sfx.riffle();
      const flying = [];
      for (let k = 0; k < 14; k++) {
        const fromL = k % 2 === 0;
        const c = makeCard(null);
        placeCard(c, fromL ? cx - 120 : cx + 120, cy - 6, fromL ? 80 : 100, .95);
        flying.push(slideCard(c, { x: cx + (fromL ? -4 : 4), y: cy - k * .6, rot: 90, sc: .95 }, 120 + k * 22).then(() => c.remove()));
        handTo(fromL ? 'L' : 'R', fromL ? cx - 110 : cx + 110, cy - 8 + (k % 3) * 4);
        await wait(24);
      }
      await Promise.all(flying);
      await Promise.all([moveHand('L', cx - 130, cy, 140), moveHand('R', cx + 130, cy, 140)]);
    }
    // strip / box
    for (let k = 0; k < 3; k++) {
      sfx.card();
      const c = makeCard(null); placeCard(c, cx, cy, 90);
      await slideCard(c, { x: cx + 40 + k * 3, y: cy + 50, rot: 90 }, 140, 'R');
      c.remove();
    }
    lp.remove(); rp.remove();
    S.pileEl = pileEl(cx, cy, 18);
    await restHands();
  }
  async function loadShoeAnimation() {
    const p = S.pileEl; if (!p) return;
    await moveHand('R', p._p.x, p._p.y, 220);
    await slideCard(p, { x: SHOE.x + 20, y: SHOE.y - 5, rot: -14 }, 520, 'R');
    p.remove(); S.pileEl = null; sfx.card();
    updateShoeVisual();
    await restHands();
  }
  async function burnCard(k = 0) {
    const code = draw(); S.discards.push(code);
    const c = makeCard(code); placeCard(c, SHOE.x - 40, SHOE.y + 4, -14);
    if (!k) say(S.settings.burn > 1 ? `Je brûle ${S.settings.burn} cartes.` : 'Première carte brûlée.', 1800);
    await moveHand('R', SHOE.x - 40, SHOE.y + 4, 200);
    sfx.card();
    await slideCard(c, { x: 640, y: 236, rot: 0 }, 420, 'R');
    await slideCard(c, { x: DISCARD.x, y: DISCARD.y, rot: 10 }, 520, 'L');
    c.remove(); updateShoeVisual();
  }
  function askCut() {
    const seated = G.guest ? [S.players.find(p => p.id === G.pid)].filter(Boolean).map(p => ({ ...p, remote: false })) : S.seats.map(s => player(s)).filter(Boolean);
    const humans = seated.filter(p => !p.bot);
    const cutter = humans.length ? B.pick(humans) : seated.length ? B.pick(seated) : null;
    const name = cutter ? cutter.name : S.dealerName;
    return new Promise(resolve => {
      const ov = $('#overlay'); ov.hidden = false;
      const min = .15, max = .85;
      let f = min + B.randFloat() * (max - min);
      ov.innerHTML = `<div class="cutbox">
        <h3>La coupe</h3>
        <p>${cutter ? `<b>${esc(name)}</b>, à vous de couper : glissez la carte jaune dans le paquet (${Math.round(min * 100)}–${Math.round(max * 100)} %).` : 'Pas de joueur : le croupier coupe lui-même.'}</p>
        <div class="deckside"><div class="zone" style="left:0;width:${min * 100}%"></div><div class="zone" style="right:0;width:${(1 - max) * 100}%"></div><div class="ycard"></div></div>
        <p class="mono">Engagement SHA-256 du sabot avant coupe : ${S.current.hash}</p>
        <div class="inl" style="justify-content:center">
          <button class="btn" id="cutRand">Au hasard</button>
          <button class="btn gold" id="cutGo">Couper ici</button>
        </div></div>`;
      const deck = ov.querySelector('.deckside'), y = ov.querySelector('.ycard');
      const show = () => { y.style.left = f * 100 + '%'; y.dataset.p = `${Math.round(f * S.total)} cartes`; };
      show();
      const setFrom = ev => { const r = deck.getBoundingClientRect(); f = Math.max(min, Math.min(max, (ev.clientX - r.left) / r.width)); show(); };
      let drag = false;
      deck.addEventListener('pointerdown', e => { drag = true; deck.setPointerCapture(e.pointerId); setFrom(e); });
      deck.addEventListener('pointermove', e => drag && setFrom(e));
      deck.addEventListener('pointerup', () => (drag = false));
      const done = () => { ov.hidden = true; ov.innerHTML = ''; sfx.card(); say(`Merci${cutter ? ' ' + name : ''}.`, 1400); resolve({ frac: f, who: name }); };
      ov.querySelector('#cutRand').onclick = () => { f = min + B.randFloat() * (max - min); show(); };
      ov.querySelector('#cutGo').onclick = done;
      if (cutter) say(`${name}, la coupe s'il vous plaît.`);
      if (cutter && cutter.remote) { ov.querySelectorAll('button').forEach(b => (b.disabled = true)); deck.style.pointerEvents = 'none'; remote(cutter, { t: 'cut', name, hash: S.current.hash, total: S.total }, 30000).then(v => { f = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : f; show(); done(); }); }
      else if (!cutter || cutter.bot) {
        ov.querySelectorAll('button').forEach(b => (b.disabled = true));
        let t = 0; const target = min + B.randFloat() * (max - min), from = f;
        const iv = setInterval(() => { t += .08; f = lerp(from, target, ease(Math.min(1, t))); show(); if (t >= 1) { clearInterval(iv); setTimeout(done, 400 * sp()); } }, 40);
      }
    });
  }

  // ================================================================ chips
  const DENOMS = [
    { v: 1000, c: '#e08a00', e: '#fff3c4' }, { v: 500, c: '#6a2bb0', e: '#e7d5ff' }, { v: 100, c: '#1b1b1b', e: '#e6e6e6' },
    { v: 25, c: '#167a3e', e: '#e9ffe9' }, { v: 5, c: '#c3121f', e: '#ffe1e1' }, { v: 1, c: '#f2f2f2', e: '#1f4fa3', light: true },
    { v: .5, c: '#e46aa8', e: '#ffe6f3' },
  ];
  const chipHTML = (d, label = true) => `<div class="chip ${d.light ? 'light' : 'dark'}" style="--c:${d.c};--e:${d.e}">${label ? (d.v === .5 ? '½' : d.v >= 1000 ? d.v / 1000 + 'K' : d.v) : ''}</div>`;
  function breakdown(amount) {
    const out = []; let a = floorHalf(amount);
    for (const d of DENOMS) while (a >= d.v - 1e-9 && out.length < 40) { out.push(d); a = Math.round((a - d.v) * 100) / 100; }
    return out;
  }
  function stackHTML(amount, withAmt = true) {
    const chips = breakdown(amount);
    const cols = []; for (let i = 0; i < chips.length; i += 10) cols.push(chips.slice(i, i + 10));
    let h = '';
    cols.forEach((col, ci) => {
      const ox = (ci - (cols.length - 1) / 2) * 30;
      col.forEach((d, k) => { h += `<div style="position:absolute;left:${ox}px;top:${-k * 3.5}px">${chipHTML(d, k === col.length - 1)}</div>`; });
    });
    if (withAmt && amount > 0) h += `<div class="amt" style="top:${22}px">${fmt(amount)}</div>`;
    return h;
  }
  const stacks = new Map();
  function setStack(key, amount, pos) {
    let s = stacks.get(key);
    if (!amount) { if (s) { s.remove(); stacks.delete(key); } return; }
    if (!s) { s = el('div', 'stack'); chipLayer.appendChild(s); stacks.set(key, s); }
    if (s._a !== amount) { s.innerHTML = stackHTML(amount); s._a = amount; }
    s.style.left = pos.x + 'px'; s.style.top = pos.y + 'px';
  }
  function renderChips() {
    const live = new Set();
    S.seats.forEach((seat, i) => {
      const g = SEATS[i];
      const put = (k, a, p) => { if (a > 0) { setStack(k, a, p); live.add(k); } };
      put(`${i}ins`, seat.ins, g.ins);
      if (seat.hands.length) seat.hands.forEach((h, hi) => { if (!h.settled && !h.hidden) put(`${i}h${hi}`, h.bet, handChipPos(i, hi)); });
      else put(`${i}h0`, seat.bet, g.P);
    });
    for (const k of [...stacks.keys()]) if (!live.has(k)) setStack(k, 0);
    S.seats.forEach((seat, i) => {
      const root = document.getElementById('seat' + i);
      root.querySelector('.main').classList.toggle('has', !!(seat.bet || seat.hands.length));
    });
  }
  async function flyStack(amount, from, to, arm, ms = 380) {
    if (amount <= 0) return;
    const s = el('div', 'stack'); s.innerHTML = stackHTML(amount, false); chipLayer.appendChild(s);
    sfx.chip();
    await tween(ms, e => {
      const x = lerp(from.x, to.x, e), y = lerp(from.y, to.y, e) - Math.sin(e * Math.PI) * 14;
      s.style.left = x + 'px'; s.style.top = y + 'px';
      if (arm) handTo(arm, x, y, true);
    });
    s.remove(); sfx.chip();
  }

  // ================================================================ seats DOM
  function buildSeats() {
    const root = $('#seats');
    root.innerHTML = '';
    SEATS.forEach((g, i) => {
      const d = el('div', 'seat'); d.id = 'seat' + i;
      d.innerHTML = `
        <div class="spot main" data-n="${i + 1}" style="left:${g.P.x}px;top:${g.P.y}px"></div>
        <div class="plabel" style="left:${g.label.x}px;top:${g.label.y}px"></div>`;
      d.querySelector('.main').addEventListener('click', () => spotClick(i, 'bet'));
      d.querySelectorAll('.spot').forEach(sp => sp.addEventListener('contextmenu', e => { e.preventDefault(); clearSpot(i); }));
      d.querySelector('.plabel').addEventListener('click', e => {
        if (e.target.classList.contains('leave')) leaveSeat(i);
        else if (S.seats[i].pid && S.phase === 'betting' && mine(player(S.seats[i]))) { S.activeSeat = i; renderSeats(); renderCtx(); }
        else if (!S.seats[i].pid) spotClick(i);
      });
      root.appendChild(d);
    });
  }
  function renderSeats() {
    S.seats.forEach((seat, i) => {
      const d = document.getElementById('seat' + i), p = player(seat);
      d.classList.toggle('empty', !p);
      d.classList.toggle('active', S.phase === 'betting' && S.activeSeat === i && !!p);
      d.classList.toggle('turn', S.turn && S.turn.i === i);
      d.querySelector('.plabel').innerHTML = p
        ? `<span class="nm">${esc(p.name)}</span>${p.bot ? ' <span class="bot">🤖</span>' : ''}${p.remote && !G.guest ? ' 🌐' : ''}${p.ready && S.phase === 'betting' ? ' ✓' : ''}${S.phase === 'betting' && (!G.guest || mine(p)) ? '<span class="leave" title="Quitter la place">✕</span>' : ''}<br><span class="bk">${fmt(p.bank)}</span>`
        : `<span class="bot">Place libre</span>`;
    });
    renderChips();
  }

  // ================================================================ betting
  /** Money moves: shared by the local UI and by guests' requests. Returns an error text or null. */
  function placeBet(i, amt) {
    const seat = S.seats[i], p = player(seat);
    if (p.bank < amt) return 'Fonds insuffisants';
    if (seat.bet + amt > S.settings.maxBet) return `Mise max ${fmt(S.settings.maxBet)}`;
    p.bank -= amt; seat.bet += amt; p.ready = false; sfx.chip();
    renderSeats(); renderCtx(); savePlayers(); return null;
  }
  function refund(i) { const seat = S.seats[i], p = player(seat); if (!p) return; p.bank += seat.bet; seat.bet = 0; p.ready = false; }
  function rebetFor(ok, mult) {
    S.seats.forEach(seat => {
      const p = player(seat); if (!p || p.bot || !seat.last || !ok(p)) return;
      const add = Math.min(seat.last.bet * mult, S.settings.maxBet) - seat.bet;
      if (add > 0 && p.bank >= add) { p.bank -= add; seat.bet += add; }
    });
    sfx.chip(); renderSeats(); renderCtx(); savePlayers();
  }
  const mine = p => !!p && (G.guest ? p.id === G.pid : !p.remote);
  function spotClick(i) {
    const seat = S.seats[i];
    if (S.phase !== 'betting' && !(S.phase === 'boot' && !seat.pid)) return;
    if (!seat.pid) { if (G.guest) G.net.send({ t: 'sit', i }); else openSit(i); return; }
    if (!mine(player(seat))) { toast(SEATS[i].P.x, SEATS[i].P.y - 50, 'Ce n’est pas votre place'); return; }
    S.activeSeat = i;
    if (G.guest) { G.net.send({ t: 'bet', i, v: S.chip }); renderSeats(); renderCtx(); return; }
    const err = placeBet(i, S.chip); if (err) toast(SEATS[i].P.x, SEATS[i].P.y - 50, err, 'lose');
  }
  function clearSpot(i) {
    if (S.phase !== 'betting' || i < 0 || !mine(player(S.seats[i]))) return;
    if (G.guest) { G.net.send({ t: 'clear', i }); return; }
    refund(i); sfx.chip(); renderSeats(); renderCtx(); savePlayers();
  }
  function rebet(mult = 1) {
    if (S.phase !== 'betting') return;
    if (G.guest) { G.net.send({ t: 'rebet', m: mult }); return; }
    rebetFor(p => !p.remote, mult);
  }
  async function botBets() {
    for (let i = 0; i < 7; i++) {
      const seat = S.seats[i], p = player(seat);
      if (!p || !p.bot || seat.bet) continue;
      const min = S.settings.minBet;
      if (p.bank < min) { say(`${p.name} n'a plus de jetons et quitte la table.`); log(`${p.name} quitte la table (fauché)`); seat.pid = null; renderSeats(); continue; }
      await wait(250 + B.randInt(400));
      if (S.phase !== 'betting') return;
      const choices = [1, 1, 2, 2, 3, 4, 5, 10].map(m => m * min).filter(v => v <= p.bank && v <= S.settings.maxBet);
      const bet = B.pick(choices);
      await flyStack(bet, SEATS[i].label, SEATS[i].P, null, 260);
      if (S.phase !== 'betting' || seat.bet) return;
      p.bank -= bet; seat.bet = bet;
      renderSeats(); renderCtx();
    }
  }
  async function enterBetting() {
    S.phase = 'betting'; S.turn = null;
    S.seats.forEach((s, i) => { const p = player(s); if (p && p.remote && !(G.net && G.net.has(p.id))) { refund(i); s.pid = null; } });
    const humans = S.seats.map((s, i) => [s, i]).filter(([s]) => player(s) && !player(s).bot && mine(player(s)));
    S.players.forEach(p => { p.ready = false; });
    if (S.activeSeat < 0 || !S.seats[S.activeSeat].pid || player(S.seats[S.activeSeat]).bot || !mine(player(S.seats[S.activeSeat]))) S.activeSeat = humans.length ? humans[0][1] : -1;
    renderSeats(); renderCtx();
    seatGuests();
    say('Faites vos jeux, messieurs-dames.');
    botBets();
  }

  // ================================================================ HUD
  function buildRack() {
    const r = $('#rack');
    r.innerHTML = DENOMS.filter(d => d.v >= 1).reverse().map(d => chipHTML(d)).join('');
    [...r.children].forEach((c, k) => {
      const v = DENOMS.filter(d => d.v >= 1).reverse()[k].v;
      c.dataset.v = v;
      c.addEventListener('click', () => { S.chip = v; sfx.chip(); renderRack(); });
    });
    renderRack();
  }
  function renderRack() {
    [...$('#rack').children].forEach(c => c.classList.toggle('sel', +c.dataset.v === S.chip));
    $('#rack').classList.toggle('dim', S.phase !== 'betting');
  }
  function setCtx(msg, buttons = []) { S.ctx = { msg, buttons }; renderCtx(); }
  function renderCtx() {
    const ctx = $('#ctx'); renderRack();
    if (S.phase === 'betting') {
      const seat = S.seats[S.activeSeat], p = seat && player(seat);
      const total = S.seats.reduce((a, s) => a + s.bet, 0);
      const anyLast = S.seats.some(s => s.last && mine(player(s)) && !player(s).bot);
      ctx.innerHTML = `<div class="msg">${p ? `Place <b>${S.activeSeat + 1}</b> · <b>${esc(p.name)}</b> (${fmt(p.bank)}) — mise ${fmt(seat.bet)}` : 'Cliquez sur une place libre (+) pour vous asseoir.'}
          <br><small>Jeton ${fmt(S.chip)} · clic = miser · clic droit = retirer · mise ${fmt(S.settings.minBet)}–${fmt(S.settings.maxBet)}</small></div>
        <button class="btn" id="bClear" ${p ? '' : 'disabled'}>Effacer</button>
        <button class="btn" id="bRebet" ${anyLast ? '' : 'disabled'}>Remiser<kbd>B</kbd></button>
        <button class="btn" id="bDouble" ${anyLast ? '' : 'disabled'}>Remiser ×2</button>
        <button class="btn" id="bShuffle" title="Mélanger maintenant">Mélanger</button>
        <button class="btn gold" id="bDeal" ${total ? '' : 'disabled'}>Distribuer<kbd>␣</kbd></button>`;
      if (G.guest) { const me = S.players.find(x => x.id === G.pid); ctx.querySelector('#bShuffle').remove(); const d = ctx.querySelector('#bDeal'); d.textContent = me && me.ready ? 'Prêt ✓' : 'Je suis prêt'; d.disabled = !S.seats.some(s => s.pid === G.pid && s.bet); }
      const poor = S.seats.map(player).find(x => x && mine(x) && broke(x));
      if (poor) {
        const b = el('button', 'btn gold', `Recharger ${esc(poor.name)} · +1000 €`); b.id = 'bRefill';
        b.onclick = () => (G.guest ? G.net.send({ t: 'refill' }) : refill(poor)); ctx.insertBefore(b, ctx.querySelector('#bClear'));
      }
      ctx.querySelector('#bClear').onclick = () => clearSpot(S.activeSeat);
      ctx.querySelector('#bRebet').onclick = () => rebet(1);
      ctx.querySelector('#bDouble').onclick = () => rebet(2);
      ctx.querySelector('#bDeal').onclick = startRound;
      if (!G.guest) ctx.querySelector('#bShuffle').onclick = shuffleNow;
      return;
    }
    const c = S.ctx || { msg: '', buttons: [] };
    ctx.innerHTML = `<div class="msg">${c.msg}</div>`;
    c.buttons.forEach(b => {
      const btn = el('button', 'btn ' + (b.cls || ''), esc(b.label) + (b.key ? `<kbd>${b.key.toUpperCase()}</kbd>` : ''));
      btn.disabled = !!b.disabled; btn.onclick = b.on;
      ctx.appendChild(btn);
    });
  }
  /** Ask the HUD for a choice. Resolves with the chosen button value. */
  function ask(msg, buttons, p) {
    if (p && p.remote) return askRemote(msg, buttons, p);
    return new Promise(res => {
      S.keymap = {};
      const bs = buttons.map(b => {
        const on = () => { if (b.disabled) return; S.keymap = {}; setCtx(`${msg} → <b>${esc(b.label)}</b>`); res(b.value); };
        if (b.key) S.keymap[b.key] = on;
        return Object.assign({}, b, { on });
      });
      setCtx(msg, bs);
    });
  }
  async function shuffleNow() {
    if (S.phase !== 'betting' || G.guest) return;
    // bets stay on the layout during the shuffle
    await newShoe(); await enterBetting();
  }

  // ================================================================ dealing
  function newHand(bet) { return { cards: [], els: [], bet, doubled: false, split: false, splitAces: false, settled: false, surrendered: false, natural: false, charlie: false, pill: null }; }
  async function dealTo(i, hi, opt = {}) {
    const seat = S.seats[i], h = seat.hands[hi];
    const code = draw();
    const c = makeCard(code);
    placeCard(c, SHOE.x - 44, SHOE.y + 6, -14);
    await moveHand('R', SHOE.x - 44, SHOE.y + 6, 230);
    sfx.card();
    const j = h.cards.length;
    const to = handCardPos(i, hi, j);
    if (opt.sideways) { to.rot += 90; to.x += 6; to.y -= 4; }
    await slideCard(c, to, 400, 'R');
    flip(c, true); count(code);
    h.cards.push(code); h.els.push(c);
    c.style.zIndex = 10 + j;
    updatePill(i, hi);
    await wait(90);
    return code;
  }
  async function dealDealer(faceUp) {
    const code = draw();
    const c = makeCard(code);
    placeCard(c, SHOE.x - 44, SHOE.y + 6, -14);
    await moveHand('R', SHOE.x - 44, SHOE.y + 6, 230);
    sfx.card();
    const n = S.dealer.cards.length + 1;
    // slide existing dealer cards to keep the row centred
    S.dealer.els.forEach((e, k) => slideCard(e, dealerCardPos(k, n), 200));
    await slideCard(c, dealerCardPos(n - 1, n), 400, 'R');
    S.dealer.cards.push(code); S.dealer.els.push(c);
    c.style.zIndex = 10 + n;
    if (faceUp) { flip(c, true); count(code); }
    else c._hole = true;
    updateDealerPill();
    await wait(90);
    return code;
  }
  const pillLayer = () => (G3 ? $('#planeTop') : cardLayer);
  function pillEl() { const p = el('div', 'total-pill'); pillLayer().appendChild(p); p.style.zIndex = 60; return p; }
  function updatePill(i, hi, cls) {
    const h = S.seats[i].hands[hi]; if (!h || !h.cards.length) return;
    if (!h.pill) h.pill = pillEl();
    const last = handCardPos(i, hi, h.cards.length - 1);
    h.pill.style.left = last.x + 26 + 'px'; h.pill.style.top = last.y - 58 + 'px';
    const v = B.handValue(h.cards);
    const nat = h.cards.length === 2 && v.total === 21 && !h.split;
    h.pill.textContent = cls === 'push' ? 'Égalité' : cls === 'win' ? 'Gagné' : cls === 'lose' ? 'Perdu' : nat ? 'Blackjack' : v.total > 21 ? v.total + ' · Sauté' : h.split && v.total === 21 ? '21' : B.handText(h.cards);
    h.pill.className = 'total-pill' + (cls ? ' ' + cls : v.total > 21 ? ' bust' : nat ? ' bj' : '');
  }
  function updateDealerPill() {
    const p = $('#dealerTotal'); const visible = S.dealer.els.map((e, k) => e._hole ? null : S.dealer.cards[k]).filter(Boolean);
    if (!visible.length) { p.hidden = true; return; }
    p.hidden = false; p.style.left = '640px'; p.style.top = (DEALER_Y + 64) + 'px';
    const v = B.handValue(visible);
    const nat = visible.length === 2 && v.total === 21;
    p.textContent = nat ? 'Blackjack' : v.total > 21 ? v.total + ' · Sauté' : B.handText(visible);
    p.className = 'total-pill' + (v.total > 21 ? ' bust' : nat ? ' bj' : '');
  }
  async function relayoutSeat(i) {
    const seat = S.seats[i];
    const moves = [];
    seat.hands.forEach((h, hi) => h.els.forEach((c, j) => {
      const to = handCardPos(i, hi, j);
      if (h.doubled && j === h.els.length - 1 && h.cards.length === 3) { to.rot += 90; to.x += 6; to.y -= 4; }
      moves.push(slideCard(c, to, 260));
    }));
    await Promise.all(moves);
    seat.hands.forEach((h, hi) => updatePill(i, hi));
    renderChips();
  }

  // ---------------------------------------------------------------- money helpers
  const posOfHand = (i, hi) => handChipPos(i, hi);
  function record(p, net, kind) {
    p.stats.net += net;
    if (kind === 'w') p.stats.w++; else if (kind === 'l') p.stats.l++; else if (kind === 'p') p.stats.p++;
    if (kind === 'bj') { p.stats.w++; p.stats.bj++; }
  }
  async function payHand(i, hi, mult, why) {
    const seat = S.seats[i], h = seat.hands[hi], p = player(seat), at = posOfHand(i, hi);
    const win = floorHalf(h.bet * mult);
    await flyStack(win, TRAY, { x: at.x + 30, y: at.y - 6 }, sideFor(at.x));
    toast(at.x, at.y - 46, `${why} +${fmt(win)}`, mult > 1 ? 'big' : 'win'); sfx.win();
    h.hidden = true; renderChips();
    await flyStack(h.bet + win, at, SEATS[i].label, null, 300);
    p.bank += h.bet + win; h.settled = true;
    record(p, win, why === 'Blackjack' ? 'bj' : 'w');
    log(`${p.name} (place ${i + 1}) : ${why}, +${fmt(win)}`);
    updatePill(i, hi, 'win'); renderSeats();
  }
  async function loseHand(i, hi, why, amount) {
    const seat = S.seats[i], h = seat.hands[hi], p = player(seat), at = posOfHand(i, hi);
    const lost = amount ?? h.bet, back = h.bet - lost;
    h.hidden = true; renderChips();
    if (lost > 0) await flyStack(lost, at, TRAY, sideFor(at.x));
    if (back > 0) { await flyStack(back, at, SEATS[i].label, null, 280); p.bank += back; }
    toast(at.x, at.y - 46, `${why}${lost ? ' −' + fmt(lost) : ''}`, 'lose');
    h.settled = true; seat.lost += lost;
    record(p, -lost, lost > 0 ? 'l' : 'p');
    log(`${p.name} (place ${i + 1}) : ${why}, −${fmt(lost)}`);
    updatePill(i, hi, lost > 0 ? 'lose' : 'push'); renderSeats();
  }
  async function pushHand(i, hi, why = 'Égalité') {
    const seat = S.seats[i], h = seat.hands[hi], p = player(seat), at = posOfHand(i, hi);
    h.hidden = true; renderChips();
    toast(at.x, at.y - 46, why, 'info');
    await flyStack(h.bet, at, SEATS[i].label, null, 300);
    p.bank += h.bet; h.settled = true; record(p, 0, 'p');
    log(`${p.name} (place ${i + 1}) : ${why}`);
    updatePill(i, hi, 'push'); renderSeats();
  }
  async function collectCards(els, pills = []) {
    pills.forEach(p => p && p.remove());
    if (!els.length) return;
    const f = els[0]._p;
    await moveHand('L', f.x, f.y, 200);
    const starts = els.map(c => ({ ...c._p }));
    await tween(420, e => {
      els.forEach((c, k) => placeCard(c, lerp(starts[k].x, DISCARD.x, e), lerp(starts[k].y, DISCARD.y, e), lerp(starts[k].rot, 10, e), lerp(starts[k].sc, .9, e)));
      handTo('L', lerp(starts[0].x, DISCARD.x, e), lerp(starts[0].y, DISCARD.y, e), true);
    });
    els.forEach(c => { if (c.dataset.code) S.discards.push(c.dataset.code); c.remove(); });
    sfx.card(); updateShoeVisual();
  }
  async function collectHand(i, hi) {
    const h = S.seats[i].hands[hi];
    await collectCards(h.els, [h.pill]); h.els = []; h.pill = null;
  }

  // ================================================================ the round
  async function startRound() {
    if (G.guest) { if (S.phase === 'betting') G.net.send({ t: 'ready' }); return; }
    if (S.phase !== 'betting' || S.busy) return;
    const playing = [];
    S.seats.forEach((s, i) => {
      const p = player(s); if (!p) return;
      if (s.bet) playing.push(i);
    });
    if (!playing.length) { say('Faites vos jeux, messieurs-dames.'); renderSeats(); return; }
    const low = playing.find(i => S.seats[i].bet < S.settings.minBet);
    if (low != null) { toast(SEATS[low].P.x, SEATS[low].P.y - 50, `Mise minimum ${fmt(S.settings.minBet)}`, 'lose'); return; }
    S.busy = true;
    try {
      await playRound(playing);
    } catch (err) {
      console.error(err);
      toast(640, 380, 'Erreur : ' + err.message, 'lose');
      await emergencyRefund();
    }
    S.busy = false;
    await enterBetting();
  }

  async function playRound(playing) {
    S.phase = 'deal'; renderSeats();
    playing.forEach(i => { const s = S.seats[i]; s.last = { bet: s.bet }; s.hands = [newHand(s.bet)]; s.ins = 0; s.lost = 0; player(s).stats.hands++; });
    savePlayers();
    setCtx('Distribution…');
    say('Les jeux sont faits, rien ne va plus.', 1500);
    log(`— Nouvelle donne · ${playing.map(i => `${player(S.seats[i]).name} ${fmt(S.seats[i].bet)}`).join(', ')}`);
    await wait(500);

    for (const i of playing) await dealTo(i, 0);
    await dealDealer(true);
    for (const i of playing) await dealTo(i, 0);
    if (!enhc()) await dealDealer(false);
    await restHands();

    const up = S.dealer.cards[0], upV = B.cardValue(up);
    if (upV === 1 && S.settings.insurance) await insurancePhase(playing);
    if (!enhc() && S.settings.surrender === 'early' && (upV === 1 || upV === 10)) await earlySurrender(playing);
    if (!enhc() && (upV === 1 || upV === 10)) {
      const bj = await peek();
      if (bj) {
        await revealHole();
        say('Blackjack du croupier.');
        log('Blackjack du croupier');
        await resolveInsurance(true);
        await settle(true);
        await finishRound();
        return;
      }
      say(upV === 1 ? 'Pas de blackjack, l’assurance est perdue.' : 'Pas de blackjack.', 1800);
      await resolveInsurance(false);
    }

    S.phase = 'play';
    for (const i of playing) {
      S.turn = { i, hi: 0 }; renderSeats();
      for (let hi = 0; hi < S.seats[i].hands.length; hi++) { S.turn.hi = hi; await playHand(i, hi); }
    }
    S.turn = null; renderSeats();

    S.phase = 'dealer'; setCtx('Le croupier joue…');
    await dealerPlay();
    const dealerBJ = B.isNatural(S.dealer.cards);
    if (enhc()) await resolveInsurance(dealerBJ);
    await settle(dealerBJ);
    await finishRound();
  }

  async function insurancePhase(playing) {
    say('Assurance, messieurs-dames ?');
    for (const i of playing) {
      const seat = S.seats[i], p = player(seat), h = seat.hands[0];
      S.turn = { i, hi: 0 }; renderSeats();
      if (B.isNatural(h.cards)) {
        const choice = p.bot ? 'no' : await ask(`<b>${esc(p.name)}</b> — vous avez blackjack et le croupier montre un As. <b>Even money</b> ? (gain garanti 1:1 au lieu de risquer l’égalité)`,
          [{ label: 'Even money', value: 'em', cls: 'gold', key: 'y' }, { label: 'Non, je tente ' + S.settings.bjPays.replace(':', ' pour '), value: 'no', key: 'n' }], p);
        if (choice === 'em') { h.natural = true; await payHand(i, 0, 1, 'Even money'); await collectHand(i, 0); }
        continue;
      }
      const amt = floorHalf(seat.bet / 2);
      if (amt <= 0 || p.bank < amt) continue;
      const tc = S.rc / Math.max(.25, (S.shoe.length - S.pos) / 52);
      const choice = p.bot ? (tc >= 3 ? 'ins' : 'no') : await ask(`<b>${esc(p.name)}</b> — assurance ? Mise ${fmt(amt)} (moitié de la mise), paie 2 pour 1 si le croupier a blackjack.`,
        [{ label: `Assurer ${fmt(amt)}`, value: 'ins', key: 'y' }, { label: 'Non merci', value: 'no', cls: 'green', key: 'n' }], p);
      if (choice === 'ins') {
        p.bank -= amt;
        await flyStack(amt, SEATS[i].label, SEATS[i].ins, null, 280);
        seat.ins = amt; renderSeats();
        log(`${p.name} prend l’assurance (${fmt(amt)})`);
      }
    }
    S.turn = null; renderSeats();
    setCtx('…');
  }
  async function resolveInsurance(dealerBJ) {
    for (let i = 6; i >= 0; i--) {
      const seat = S.seats[i], p = player(seat); if (!seat.ins || !p) continue;
      const g = SEATS[i], amt = seat.ins;
      if (dealerBJ) {
        await flyStack(amt * 2, TRAY, { x: g.ins.x + 24, y: g.ins.y }, sideFor(g.ins.x));
        toast(g.ins.x, g.ins.y - 30, `Assurance +${fmt(amt * 2)}`, 'win');
        seat.ins = 0; renderChips();
        await flyStack(amt * 3, g.ins, g.label, null, 280);
        p.bank += amt * 3; p.stats.net += amt * 2;
        log(`${p.name} : assurance gagnée +${fmt(amt * 2)}`);
      } else {
        seat.ins = 0; renderChips();
        await flyStack(amt, g.ins, TRAY, sideFor(g.ins.x), 300);
        p.stats.net -= amt;
        log(`${p.name} : assurance perdue −${fmt(amt)}`);
      }
      renderSeats();
    }
    await restHands();
  }
  async function earlySurrender(playing) {
    for (const i of playing) {
      const seat = S.seats[i], p = player(seat), h = seat.hands[0];
      if (h.settled || B.isNatural(h.cards)) continue;
      S.turn = { i, hi: 0 }; renderSeats();
      let choice;
      if (p.bot) choice = B.strategy(h.cards, S.dealer.cards[0], { canSurrender: true, h17: S.settings.h17 }) === 'R' ? 'r' : 'no';
      else choice = await ask(`<b>${esc(p.name)}</b> — <b>abandon anticipé</b> avant que le croupier vérifie son blackjack ? (vous récupérez la moitié)`,
        [{ label: 'Abandonner', value: 'r', cls: 'red', key: 'r' }, { label: 'Continuer', value: 'no', key: 'n' }], p);
      if (choice === 'r') await doSurrender(i, 0, true);
    }
    S.turn = null; renderSeats();
  }
  async function peek() {
    const hole = S.dealer.els[1];
    setCtx('Le croupier vérifie son blackjack…');
    await moveHand('R', hole._p.x + 10, hole._p.y + 20, 220);
    const p = { ...hole._p };
    await tween(260, e => { hole.style.transform = `translate(${p.x - W / 2}px, ${p.y - H / 2 - e * 8}px) rotate(${-e * 7}deg)`; });
    await wait(450);
    await tween(220, e => { hole.style.transform = `translate(${p.x - W / 2}px, ${p.y - H / 2 - (1 - e) * 8}px) rotate(${-(1 - e) * 7}deg)`; });
    placeCard(hole, p.x, p.y, p.rot, p.sc);
    await restHands();
    return B.isNatural(S.dealer.cards);
  }
  async function revealHole() {
    const k = S.dealer.els.findIndex(e => e._hole); if (k < 0) return;
    const c = S.dealer.els[k];
    await moveHand('L', c._p.x - 10, c._p.y + 10, 220);
    flip(c, true); c._hole = false; count(S.dealer.cards[k]);
    updateDealerPill();
    await wait(260);
    await restHands();
  }

  function legal(i, hi) {
    const seat = S.seats[i], h = seat.hands[hi], p = player(seat), st = S.settings;
    const two = h.cards.length === 2;
    const lockedAces = h.splitAces && !st.hitSplitAces;
    const tot = B.handValue(h.cards).total;
    const dblRule = st.doubleOn === 'any' || (st.doubleOn === '9-11' ? tot >= 9 && tot <= 11 : tot >= 10 && tot <= 11);
    const pair = two && (st.splitByValue ? B.cardValue(h.cards[0]) === B.cardValue(h.cards[1]) : h.cards[0][0] === h.cards[1][0]);
    const isA = two && h.cards[0][0] === 'A';
    return {
      H: !lockedAces,
      S: true,
      D: two && !lockedAces && dblRule && (!h.split || st.das) && p.bank >= h.bet,
      P: pair && seat.hands.length < st.maxHands && p.bank >= h.bet && (!isA || !h.split || st.resplitAces),
      R: two && st.surrender !== 'none' && seat.hands.length === 1 && !h.split,
    };
  }
  const canSettleNow = () => !enhc() || ![1, 10].includes(B.cardValue(S.dealer.cards[0]));

  async function playHand(i, hi) {
    const seat = S.seats[i], p = player(seat);
    for (;;) {
      const h = seat.hands[hi];
      if (h.settled) return;
      if (h.cards.length === 1) { await dealTo(i, hi); await restHands(); }
      const v = B.handValue(h.cards);
      if (v.total > 21) {
        sfx.bust(); say(`${v.total}, sauté.`, 1400);
        await loseHand(i, hi, 'Sauté'); await collectHand(i, hi); await restHands();
        return;
      }
      if (h.cards.length === 2 && !h.split && v.total === 21) {
        h.natural = true;
        say(`Blackjack pour ${p.name} !`, 1600);
        if (canSettleNow()) { await payHand(i, hi, bjMult(), 'Blackjack'); await collectHand(i, hi); await restHands(); }
        return;
      }
      if (v.total === 21) return;
      if (S.settings.charlie && h.cards.length >= S.settings.charlie) {
        h.charlie = true;
        if (canSettleNow()) { await payHand(i, hi, 1, `Charlie ${S.settings.charlie} cartes`); await collectHand(i, hi); await restHands(); }
        return;
      }
      if (h.doubled) return;
      const L = legal(i, hi);
      if (h.splitAces && !S.settings.hitSplitAces && !L.P) return;
      const a = await askAction(i, hi, L);
      if (a === 'S') { log(`${p.name} reste sur ${B.handText(h.cards)}`); return; }
      if (a === 'H') { await dealTo(i, hi); await restHands(); continue; }
      if (a === 'D') {
        p.bank -= h.bet;
        await flyStack(h.bet, SEATS[i].label, { x: posOfHand(i, hi).x + 26, y: posOfHand(i, hi).y }, null, 260);
        h.bet *= 2; h.doubled = true; renderSeats();
        log(`${p.name} double (${fmt(h.bet)})`);
        await dealTo(i, hi, { sideways: true }); await restHands();
        continue;
      }
      if (a === 'P') { await doSplit(i, hi); continue; }
      if (a === 'R') { await doSurrender(i, hi, S.settings.surrender === 'early'); return; }
    }
  }
  function askAction(i, hi, L) {
    const seat = S.seats[i], h = seat.hands[hi], p = player(seat), st = S.settings;
    const opt = { canSplit: L.P, canDouble: L.D, canSurrender: L.R, das: st.das, h17: st.h17, enhc: enhc() };
    const best = B.strategy(h.cards, S.dealer.cards[0], opt);
    if (p.bot) {
      setCtx(`<b>${esc(p.name)}</b> 🤖 réfléchit… (${B.handText(h.cards)})`);
      return wait(550 + B.randInt(500)).then(() => (L[best] ? best : L.H ? 'H' : 'S'));
    }
    const names = { H: 'Carte', S: 'Je reste', D: 'Doubler', P: 'Partager', R: 'Abandonner' };
    const hint = st.showHint ? ` · <span class="hint">Conseil : ${names[L[best] ? best : 'H']}</span>` : '';
    const multi = seat.hands.length > 1 ? ` · main ${hi + 1}/${seat.hands.length}` : '';
    return ask(`<b>${esc(p.name)}</b>${multi} — <b>${B.handText(h.cards)}</b> contre ${B.label(S.dealer.cards[0])}${hint}`, [
      { label: 'Carte', value: 'H', key: 'h', cls: 'green', disabled: !L.H },
      { label: 'Je reste', value: 'S', key: 's', cls: 'red' },
      { label: 'Doubler', value: 'D', key: 'd', cls: 'gold', disabled: !L.D },
      { label: 'Partager', value: 'P', key: 'p', disabled: !L.P },
      ...(st.surrender !== 'none' ? [{ label: 'Abandonner', value: 'R', key: 'r', disabled: !L.R }] : []),
    ], p);
  }
  async function doSplit(i, hi) {
    const seat = S.seats[i], p = player(seat), h = seat.hands[hi];
    p.bank -= h.bet;
    const isA = h.cards[0][0] === 'A';
    const nh = newHand(h.bet);
    nh.cards.push(h.cards.pop()); nh.els.push(h.els.pop());
    nh.split = h.split = true; nh.splitAces = h.splitAces = isA;
    seat.hands.splice(hi + 1, 0, nh);
    log(`${p.name} partage ${B.label(nh.cards[0])}`);
    say('Partage.', 1000);
    nh.hidden = true;
    await relayoutSeat(i);
    await flyStack(h.bet, SEATS[i].label, posOfHand(i, hi + 1), null, 260);
    nh.hidden = false; renderSeats(); relayoutSeat(i);
  }
  async function doSurrender(i, hi, early) {
    const seat = S.seats[i], p = player(seat), h = seat.hands[hi];
    h.surrendered = true; h.early = early;
    say('Abandon.', 1000);
    if (early || canSettleNow()) {
      await loseHand(i, hi, 'Abandon', floorHalf(h.bet / 2));
      await collectHand(i, hi); await restHands();
    } else {
      // European no-hole-card: the surrender only stands if the dealer has no blackjack
      setStackLabel(i, hi);
    }
  }
  function setStackLabel(i, hi) { const h = S.seats[i].hands[hi]; if (h.pill) { h.pill.textContent = 'Abandon (en attente)'; h.pill.className = 'total-pill push'; } }

  async function dealerPlay() {
    const hands = S.seats.flatMap(s => s.hands.filter(h => !h.settled));
    const live = hands.filter(h => !h.natural && !h.surrendered && !h.charlie);
    const insPending = S.seats.some(s => s.ins > 0);
    if (!enhc()) await revealHole();
    else if (hands.length || insPending) await dealDealer(true);
    if (live.length && !B.isNatural(S.dealer.cards)) {
      while (B.dealerMustHit(S.dealer.cards, S.settings.h17)) { await wait(200); await dealDealer(true); }
    }
    await restHands();
    const v = B.handValue(S.dealer.cards);
    if (S.dealer.cards.length >= 2) {
      say(B.isNatural(S.dealer.cards) ? 'Blackjack du croupier.' : v.total > 21 ? `${v.total}, le croupier saute !` : `Le croupier a ${v.total}.`, 1800);
      log(`Croupier : ${S.dealer.cards.map(B.label).join(' ')} → ${B.handText(S.dealer.cards)}`);
    }
    await wait(400);
  }

  async function settle(dealerBJ) {
    S.phase = 'settle'; setCtx('Paiement…');
    const dv = B.handValue(S.dealer.cards).total, bust = dv > 21;
    for (let i = 6; i >= 0; i--) { // the dealer pays from third base to first base
      const seat = S.seats[i]; if (!player(seat)) continue;
      for (let hi = seat.hands.length - 1; hi >= 0; hi--) {
        const h = seat.hands[hi]; if (h.settled) continue;
        const pt = B.handValue(h.cards).total;
        if (h.surrendered) {
          if (dealerBJ && !h.early) await loseHand(i, hi, 'Abandon refusé (BJ croupier)');
          else await loseHand(i, hi, 'Abandon', floorHalf(h.bet / 2));
        } else if (h.natural || (!h.split && B.isNatural(h.cards))) {
          if (dealerBJ) await pushHand(i, hi, 'Blackjack contre blackjack');
          else await payHand(i, hi, bjMult(), 'Blackjack');
        } else if (h.charlie) {
          if (dealerBJ) await loseHand(i, hi, 'BJ croupier');
          else await payHand(i, hi, 1, `Charlie ${S.settings.charlie} cartes`);
        } else if (dealerBJ) {
          if (S.settings.hole === 'enhc_obo') await loseHand(i, hi, 'BJ croupier (mise initiale)', Math.min(h.bet, Math.max(0, seat.bet - seat.lost)));
          else await loseHand(i, hi, 'BJ croupier');
        } else if (bust || pt > dv) await payHand(i, hi, 1, 'Gagné');
        else if (pt === dv) await pushHand(i, hi);
        else await loseHand(i, hi, 'Perdu');
        await wait(120);
      }
    }
    await restHands();
  }

  async function finishRound() {
    setCtx('Ramassage des cartes…');
    await wait(900);
    for (let i = 6; i >= 0; i--) for (let hi = S.seats[i].hands.length - 1; hi >= 0; hi--) await collectHand(i, hi);
    await collectCards(S.dealer.els); S.dealer = { cards: [], els: [] };
    $('#dealerTotal').hidden = true;
    await restHands();
    S.seats.forEach(s => { s.hands = []; s.bet = 0; s.ins = 0; });
    renderSeats(); savePlayers();
    S.players.forEach(p => { if (!p.bot && p.bank < S.settings.minBet && S.seats.some(s => s.pid === p.id)) toast(640, 470, `${p.name} : plus assez de jetons — rechargez dans « Joueurs »`, 'info'); });
    if (S.cutReached) await newShoe();
  }
  async function emergencyRefund() {
    // something broke mid-round: give every unsettled stake back and clear the felt
    S.seats.forEach(s => {
      const p = player(s); if (!p) return;
      const onTable = s.ins + (s.hands.length ? s.hands.reduce((a, h) => a + (h.settled ? 0 : h.bet), 0) : 0);
      p.bank += onTable; s.hands.forEach(h => { h.els.forEach(c => c.remove()); h.pill && h.pill.remove(); });
      s.hands = []; s.bet = s.ins = 0;
    });
    S.dealer.els.forEach(c => c.remove()); S.dealer = { cards: [], els: [] };
    $('#dealerTotal').hidden = true;
    renderSeats(); savePlayers(); await restHands();
  }

  // ================================================================ modals
  function openModal(html, wire) {
    $('#modalBody').innerHTML = html; $('#modal').hidden = false;
    if (wire) wire($('#modalBody'));
  }
  const closeModal = () => { if (G.guest && !G.pid) return; $('#modal').hidden = true; };
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.hasAttribute('data-close')) closeModal(); });

  function openSit(i) {
    if (S.phase !== 'betting' && S.phase !== 'boot') { toast(SEATS[i].P.x, SEATS[i].P.y - 50, 'Attendez la fin de la donne'); return; }
    const opts = S.players.map(p => `<button class="btn" data-pid="${p.id}">${esc(p.name)}${p.bot ? ' 🤖' : ''} · ${fmt(p.bank)}${S.seats.some(s => s.pid === p.id) ? ' (déjà assis)' : ''}</button>`).join(' ');
    openModal(`<h2>Place ${i + 1}</h2>
      <h3>Joueur existant</h3><div class="inl">${opts || '<p>Aucun joueur.</p>'}</div>
      <p>Un même joueur peut jouer plusieurs places, comme au casino.</p>
      <h3>Nouveau joueur</h3>
      <div class="form">
        <label>Nom<input type="text" id="npName" maxlength="18" placeholder="Prénom"/></label>
        <label>Bankroll (€)<input type="number" id="npBank" value="1000" min="1" step="1"/></label>
        <label class="chk"><input type="checkbox" id="npBot"/> Robot (joue la stratégie de base)</label>
        <div><button class="btn gold" id="npGo">S’asseoir</button></div>
      </div>`, m => {
      m.querySelectorAll('[data-pid]').forEach(b => b.onclick = () => { S.seats[i].pid = b.dataset.pid; S.activeSeat = i; closeModal(); afterSeatChange(); });
      m.querySelector('#npGo').onclick = () => {
        const name = m.querySelector('#npName').value.trim() || 'Joueur ' + (S.players.length + 1);
        const bank = Math.max(1, Math.floor(+m.querySelector('#npBank').value || 1000));
        const p = mkPlayer(name, bank, m.querySelector('#npBot').checked);
        S.players.push(p); S.seats[i].pid = p.id; S.activeSeat = i;
        log(`${name} s’assoit place ${i + 1} (${fmt(bank)})`);
        closeModal(); afterSeatChange();
      };
      m.querySelector('#npName').focus();
    });
  }
  function afterSeatChange() {
    const seat = S.seats[S.activeSeat], p = seat && player(seat);
    if (p) say(`Bienvenue ${p.name}.`, 1400);
    savePlayers(); renderSeats(); renderCtx();
    if (S.phase === 'betting') botBets();
  }
  function leaveSeat(i) {
    if (S.phase !== 'betting') return;
    if (G.guest) { G.net.send({ t: 'leave', i }); return; }
    refund(i); const p = player(S.seats[i]);
    S.seats[i].pid = null; if (S.activeSeat === i) S.activeSeat = -1;
    if (p) log(`${p.name} quitte la place ${i + 1}`);
    savePlayers(); renderSeats(); renderCtx();
  }

  function openPlayers() {
    const rows = S.players.map(p => {
      const seats = S.seats.map((s, i) => s.pid === p.id ? i + 1 : null).filter(Boolean).join(', ') || '—';
      return `<tr><td><b>${esc(p.name)}</b>${p.bot ? ' 🤖' : ''}</td><td class="num">${fmt(p.bank)}</td><td>${seats}</td>
        <td class="num">${p.stats.hands}</td><td class="num">${p.stats.w}/${p.stats.l}/${p.stats.p}</td><td class="num">${p.stats.bj}</td>
        <td class="num" style="color:${p.stats.net >= 0 ? '#4ade80' : '#f87171'}">${p.stats.net >= 0 ? '+' : ''}${fmt(p.stats.net)}</td>
        <td><button class="btn" data-top="${p.id}" title="Recharger 1000 €">+1000</button> <button class="btn" data-del="${p.id}" title="Supprimer">✕</button></td></tr>`;
    }).join('');
    openModal(`<h2>Joueurs</h2>
      <p>Ajoutez des personnes (sur le même écran, chacun joue à son tour) ou des robots. Cliquez ensuite sur une place libre « + » de la table pour les asseoir.</p>
      <table class="ptable"><tr><th>Nom</th><th class="num">Bankroll</th><th>Places</th><th class="num">Mains</th><th class="num">G/P/É</th><th class="num">BJ</th><th class="num">Net</th><th></th></tr>${rows}</table>
      <h3>Ajouter</h3>
      <div class="inl"><input type="text" id="apName" placeholder="Nom" maxlength="18"/><input type="number" id="apBank" value="1000" style="width:110px"/>
        <label class="inl"><input type="checkbox" id="apBot"/> robot</label>
        <label class="inl">place <select id="apSeat"><option value="">—</option>${S.seats.map((s, i) => s.pid ? '' : `<option value="${i}">${i + 1}</option>`).join('')}</select></label>
        <button class="btn gold" id="apGo">Ajouter</button></div>`, m => {
      m.querySelectorAll('[data-top]').forEach(b => b.onclick = () => { const p = S.players.find(x => x.id === b.dataset.top); p.bank += 1000; p.stats.start += 1000; log(`${p.name} recharge 1000 €`); savePlayers(); renderSeats(); openPlayers(); });
      m.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
        if (S.phase !== 'betting' && S.seats.some(s => s.pid === b.dataset.del)) { alert('Ce joueur est en jeu : attendez la fin de la donne.'); return; }
        S.seats.forEach((s, i) => { if (s.pid === b.dataset.del) { refund(i); s.pid = null; } });
        S.players = S.players.filter(x => x.id !== b.dataset.del); savePlayers(); renderSeats(); renderCtx(); openPlayers();
      });
      m.querySelector('#apGo').onclick = () => {
        const name = m.querySelector('#apName').value.trim(); if (!name) return;
        const p = mkPlayer(name, Math.max(1, Math.floor(+m.querySelector('#apBank').value || 1000)), m.querySelector('#apBot').checked);
        S.players.push(p);
        const si = m.querySelector('#apSeat').value;
        if (si !== '' && (S.phase === 'betting' || S.phase === 'boot')) { S.seats[+si].pid = p.id; S.activeSeat = +si; }
        log(`Nouveau joueur : ${name}`);
        savePlayers(); renderSeats(); renderCtx(); if (S.phase === 'betting') botBets(); openPlayers();
      };
    });
  }

  function openRules() {
    const st = S.settings;
    const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chk = (id, l, v) => `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}/> ${l}</label>`;
    const locked = S.phase !== 'betting';
    openModal(`<h2>Règles de la table — blackjack français</h2>
      <p>Le croupier ne prend qu’une carte ; il tire la seconde quand tous les joueurs ont fini. S’il fait blackjack, doubles et partages sont perdus en entier. Par défaut : six jeux, cinq cartes brûlées, reste à tous les 17, doubler sur tout total, une seule carte par As partagé, pas d’abandon, blackjack payé 3 pour 2.</p>
      ${locked ? '<p class="bad">Modifiables entre deux donnes uniquement.</p>' : ''}
      <h3>Sabot</h3><div class="form">
        <label>Nombre de jeux${sel('r_decks', [[1, '1 jeu'], [2, '2 jeux'], [4, '4 jeux'], [6, '6 jeux'], [8, '8 jeux']], st.decks)}</label>
        <label>Pénétration (carte de coupe)${sel('r_pen', [[.5, '50 %'], [.6, '60 %'], [.66, '66 %'], [.75, '75 %'], [.8, '80 %'], [.85, '85 %']], st.penetration)}</label>
        <label class="full">Mélange${sel('r_algo', [['crypto', 'Fisher-Yates cryptographique — parfaitement uniforme'], ['physical', 'Simulation physique (14 riffles + strips, modèle Gilbert-Shannon-Reeds)']], st.algo)}</label>
        <label>Cartes brûlées${sel('r_burn', [[0, 'Aucune'], [1, 'Une'], [5, 'Cinq (usage français)']], st.burn)}</label>
        <label>Changement de croupier${sel('r_dealer', [[0, 'Jamais'], [1, 'Chaque sabot'], [3, 'Tous les 3 sabots'], [5, 'Tous les 5 sabots']], st.dealerEvery)}</label>
      </div>
      <h3>Croupier</h3><div class="form">
        <label>Sur 17 souple${sel('r_h17', [['0', 'Reste (S17)'], ['1', 'Tire (H17)']], st.h17 ? '1' : '0')}</label>
        <label>Carte cachée${sel('r_hole', [['enhc', 'Européenne : pas de carte cachée (tout perdu si BJ)'], ['enhc_obo', 'Européenne OBO : seule la mise initiale perdue']], st.hole)}</label>
      </div>
      <h3>Joueur</h3><div class="form">
        <label>Blackjack paie${sel('r_bj', [['3:2', '3 pour 2'], ['6:5', '6 pour 5'], ['1:1', '1 pour 1']], st.bjPays)}</label>
        <label>Doubler sur${sel('r_dbl', [['any', 'Deux cartes quelconques'], ['9-11', '9, 10, 11'], ['10-11', '10, 11']], st.doubleOn)}</label>
        <label>Mains max après partages${sel('r_max', [[2, '2'], [3, '3'], [4, '4']], st.maxHands)}</label>
        <label>Abandon${sel('r_sur', [['none', 'Interdit'], ['late', 'Autorisé (sauf blackjack du croupier)'], ['early', 'Autorisé, même contre un blackjack']], st.surrender)}</label>
        <label>Charlie${sel('r_charlie', [[0, 'Non'], [5, '5 cartes gagnent'], [6, '6 cartes'], [7, '7 cartes']], st.charlie)}</label>
        ${chk('r_das', 'Doubler après partage', st.das)}
        ${chk('r_rsa', 'Re-partager les As', st.resplitAces)}
        ${chk('r_hsa', 'Tirer après partage des As', st.hitSplitAces)}
        ${chk('r_sbv', 'Partager deux figures différentes (R-D…)', st.splitByValue)}
        ${chk('r_ins', 'Assurance & even money proposés', st.insurance)}
      </div>
      <h3>Mises</h3><div class="form">
        <label>Mise min (€)<input type="number" id="r_min" value="${st.minBet}" min="1"/></label>
        <label>Mise max (€)<input type="number" id="r_maxb" value="${st.maxBet}" min="1"/></label>
      </div>
      <h3>Affichage</h3><div class="form">
        <label>Vitesse${sel('r_speed', [[1.6, 'Lente'], [1, 'Normale'], [.6, 'Rapide'], [.3, 'Éclair']], st.speed)}</label>
        <div></div>
        ${chk('r_count', 'Afficher le comptage Hi-Lo', st.showCount)}
        ${chk('r_hint', 'Conseil stratégie de base', st.showHint)}
      </div>
      <div class="inl" style="margin-top:1rem;justify-content:flex-end"><button class="btn" id="r_def">Par défaut</button><button class="btn gold" id="r_ok" ${locked ? 'disabled' : ''}>Appliquer</button></div>`, m => {
      const v = id => m.querySelector('#' + id);
      v('r_def').onclick = () => { if (locked) return; const keep = { sound: st.sound, voice: st.voice }; S.settings = Object.assign({}, DEFAULTS, keep); applySettings(st); closeModal(); };
      v('r_ok').onclick = () => {
        const prev = Object.assign({}, st);
        Object.assign(S.settings, {
          decks: +v('r_decks').value, penetration: +v('r_pen').value, algo: v('r_algo').value, burn: +v('r_burn').value, dealerEvery: +v('r_dealer').value,
          h17: v('r_h17').value === '1', hole: v('r_hole').value, bjPays: v('r_bj').value, doubleOn: v('r_dbl').value, maxHands: +v('r_max').value,
          surrender: v('r_sur').value, charlie: +v('r_charlie').value, das: v('r_das').checked, resplitAces: v('r_rsa').checked, hitSplitAces: v('r_hsa').checked,
          splitByValue: v('r_sbv').checked, insurance: v('r_ins').checked,
          minBet: Math.max(1, +v('r_min').value || 5), maxBet: Math.max(1, +v('r_maxb').value || 1000), speed: +v('r_speed').value, showCount: v('r_count').checked, showHint: v('r_hint').checked,
        });
        if (S.settings.maxBet < S.settings.minBet) S.settings.maxBet = S.settings.minBet;
        applySettings(prev); closeModal();
      };
    });
  }
  async function applySettings(prev) {
    const st = S.settings;
    saveSettings();
    document.documentElement.style.setProperty('--flip', (.32 * st.speed) + 's');
    $('#printBJ').textContent = 'BLACKJACK PAYE ' + st.bjPays.replace(':', ' POUR ');
    $('#printRule').textContent = st.h17 ? 'LE CROUPIER TIRE SUR 17 SOUPLE' : 'LE CROUPIER TIRE À 16 ET RESTE À TOUS LES 17';
    $('#printIns').textContent = st.insurance ? '— ASSURANCE PAYE 2 POUR 1 —' : '';
    $('#btnSound').classList.toggle('off', !st.sound); $('#btnVoice').classList.toggle('off', !st.voice);
    renderSeats(); renderCtx(); updateShoeInfo();
    if (prev && (prev.decks !== st.decks || prev.algo !== st.algo || prev.penetration !== st.penetration) && S.phase === 'betting') {
      log('Règles du sabot modifiées : nouveau sabot');
      await newShoe(); await enterBetting();
    }
  }

  function openFair() {
    const cur = S.current;
    const item = (s, isCur) => `<div class="shoeitem">
      <div><b>Sabot n°${s.no}</b> · ${new Date(s.date).toLocaleString('fr-FR')} · ${s.decks} jeux · ${s.algo === 'crypto' ? 'Fisher-Yates crypto' : 'mélange physique'} · coupe à ${s.cut ?? '—'} par ${esc(s.cutter || '—')}</div>
      <div class="mono">SHA-256 : ${s.hash}</div>
      ${isCur ? '<p>Ordre et sel révélés à la fin de ce sabot.</p>' : `<details><summary>Révéler l’ordre et vérifier</summary>
        <div class="mono">sel : ${s.salt}</div>
        <div class="mono" style="max-height:120px;overflow:auto;margin:.4rem 0">${s.pre.join(' ')}</div>
        <button class="btn" data-verify="${s.no}">Vérifier l’empreinte</button> <span data-res="${s.no}"></span></details>`}
    </div>`;
    openModal(`<h2>Équité du tirage</h2>
      <p>Chaque sabot est mélangé avec <b>crypto.getRandomValues</b> (générateur cryptographique du navigateur, alimenté par l’entropie du système) et un tirage sans biais (rejet), jamais <code>Math.random</code>. En mode « Fisher-Yates », chacune des n! permutations du sabot a exactement la même probabilité.</p>
      <p>Avant la coupe, le croupier publie l’empreinte <b>SHA-256(sel | ordre des cartes)</b>. L’ordre ne peut donc plus changer : à la fin du sabot, le sel et l’ordre sont révélés ici et vous pouvez recalculer l’empreinte. La coupe (choisie par un joueur) fait ensuite simplement tourner le paquet.</p>
      <h3>Sabot en cours</h3>${cur ? item(cur, true) : '<p>—</p>'}
      <div class="inl"><button class="btn" id="fNew" ${S.phase === 'betting' ? '' : 'disabled'}>Terminer ce sabot et le révéler</button></div>
      <h3>Sabots précédents</h3>${S.history.length ? S.history.map(s => item(s, false)).join('') : '<p>Aucun pour l’instant.</p>'}`, m => {
      m.querySelectorAll('[data-verify]').forEach(b => b.onclick = async () => {
        const s = S.history.find(x => x.no === +b.dataset.verify);
        const h = await B.sha256Hex(B.commitString(s.salt, s.pre));
        const okDeck = [...s.pre].sort().join() === B.freshShoe(s.decks).sort().join();
        m.querySelector(`[data-res="${s.no}"]`).innerHTML = h === s.hash && okDeck ? '<span class="ok">✓ empreinte identique, sabot complet</span>' : '<span class="bad">✗ ne correspond pas</span>';
      });
      m.querySelector('#fNew').onclick = async () => { closeModal(); await shuffleNow(); openFair(); };
    });
  }
  function openLog() {
    openModal(`<h2>Journal</h2><div class="loglist">${S.log.map(l => `<div><span class="t">${l.t.toLocaleTimeString('fr-FR')}</span>${esc(l.msg)}</div>`).join('') || '<p>Vide.</p>'}</div>`);
  }

  // ================================================================ wiring
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open]'); if (!o) return;
    ({ players: openPlayers, rules: openRules, fair: openFair, log: openLog, invite: openInvite })[o.dataset.open]();
  });
  $('#btnSound').onclick = () => { S.settings.sound = !S.settings.sound; saveSettings(); applySettings(); if (S.settings.sound) sfx.chip(); };
  $('#btnVoice').onclick = () => { S.settings.voice = !S.settings.voice; saveSettings(); applySettings(); if (S.settings.voice) say('Voix du croupier activée.'); };
  $('#btnDealer').onclick = () => { if (S.phase === 'betting' || G.guest) changeDealer(false); };
  document.addEventListener('keydown', e => {
    if (!$('#modal').hidden || e.target.matches('input,select,textarea')) { if (e.key === 'Escape') closeModal(); return; }
    const k = e.key.toLowerCase();
    if (S.phase === 'betting') {
      if ((k === ' ' || k === 'enter') && !e.target.closest('button')) { e.preventDefault(); startRound(); }
      else if (k === 'b') rebet(1);
      return;
    }
    if (S.keymap && S.keymap[k]) { e.preventDefault(); S.keymap[k](); }
  });

  function fit() {
    const w = $('#stageWrap').clientWidth, h = $('#stageWrap').clientHeight;
    const s = Math.min(w / 1280, h / 760);
    stage.style.transform = `translate(${(w - 1280 * s) / 2}px, ${(h - 760 * s) / 2}px) scale(${s})`;
  }
  new ResizeObserver(fit).observe($('#stageWrap'));
  window.addEventListener('resize', fit);

  function buildTray() {
    const cols = [DENOMS[0], DENOMS[1], DENOMS[2], DENOMS[2], DENOMS[3], DENOMS[3], DENOMS[4], DENOMS[4], DENOMS[5]];
    $('#tray').innerHTML = cols.map(d => `<div class="col" style="height:34px;background:repeating-linear-gradient(0deg, ${d.c} 0 3px, ${d.e} 3px 4px);"></div>`).join('');
  }


  // ================================================================ online table
  // ---- host side
  /** Ask a distant player something; resolves undefined if they are gone or too slow. */
  function remote(p, m, ms) {
    if (!G.net || !G.net.has(p.id)) return Promise.resolve(undefined);
    const id = ++G.seq;
    return new Promise(res => {
      const t = setTimeout(() => end(undefined), ms);
      const end = v => { clearTimeout(t); G.waits.delete(id); G.net.send(p.id, { t: 'cancel' }); res(v); };
      G.waits.set(id, { pid: p.id, end });
      G.net.send(p.id, { ...m, id });
    });
  }
  async function askRemote(msg, buttons, p) {
    const fb = buttons.find(b => b.value === 'S') ? 'S' : 'no';
    setCtx(`<b>${esc(p.name)}</b> 🌐 réfléchit… (60 s)`);
    const v = await remote(p, { t: 'ask', msg, buttons: buttons.map(({ label, value, key, cls, disabled }) => ({ label, value, key, cls, disabled: !!disabled })) }, 60000);
    const ok = buttons.find(b => b.value === v && !b.disabled);
    if (!ok) log(`${p.name} : pas de réponse, ${fb === 'S' ? 'reste' : 'refuse'} d’office`);
    const r = ok || buttons.find(b => b.value === fb);
    setCtx(`<b>${esc(p.name)}</b> → <b>${esc(r.label)}</b>`);
    return r.value;
  }
  function onHello(name, token) {
    let p = S.players.find(x => x.remote && x.token === token);
    if (!p) { p = mkPlayer(name, 1000, false); p.remote = true; p.token = token; S.players.push(p); }
    p.name = name; p.wantSeat = true;
    log(`${name} rejoint la table à distance`); say(`Bienvenue ${name}.`, 1600);
    G.snap = null; savePlayers(); seatGuests(); return p.id;
  }
  /** Newcomers get a free seat by themselves, as soon as the table is between two hands. */
  function seatGuests() {
    if (S.phase !== 'betting') return;
    let moved = false;
    S.players.filter(p => p.remote && p.wantSeat).forEach(p => {
      p.wantSeat = false;
      if (S.seats.some(s => s.pid === p.id)) return;
      const i = [3, 4, 2, 5, 1, 6, 0].find(k => !S.seats[k].pid); if (i == null) return;
      S.seats[i].pid = p.id; S.seats[i].last = null; moved = true; log(`${p.name} s’assoit place ${i + 1}`);
    });
    if (moved) { savePlayers(); renderSeats(); renderCtx(); }
  }
  /** Out of chips: a free refill, only when nothing is left to play with. */
  const broke = p => p && !p.bot && p.bank < S.settings.minBet && !S.seats.some(s => s.pid === p.id && s.bet);
  function refill(p) { if (!broke(p)) return; p.bank += 1000; p.stats.start += 1000; log(`${p.name} recharge 1000 €`); savePlayers(); renderSeats(); renderCtx(); }
  function onGuestMsg(pid, m) {
    const p = S.players.find(x => x.id === pid); if (!p) return;
    if (m.t === 'answer') { const w = G.waits.get(m.id); if (w && w.pid === pid) w.end(m.v); return; }
    if (S.phase !== 'betting') return;
    if (m.t === 'ready') { p.ready = !p.ready; renderSeats(); return; }
    if (m.t === 'refill') { refill(p); return; }
    if (m.t === 'rebet') { rebetFor(x => x === p, m.m === 2 ? 2 : 1); return; }
    if (!Number.isInteger(m.i) || m.i < 0 || m.i > 6) return;
    const seat = S.seats[m.i];
    if (m.t === 'sit') { if (!seat.pid) { seat.pid = pid; seat.last = null; log(`${p.name} s’assoit place ${m.i + 1}`); savePlayers(); renderSeats(); renderCtx(); } return; }
    if (seat.pid !== pid) return;
    if (m.t === 'bet' && DENOMS.some(d => d.v === m.v && d.v >= 1)) { const err = placeBet(m.i, m.v); if (err) G.net.send(pid, { t: 'toast', x: SEATS[m.i].P.x, y: SEATS[m.i].P.y - 50, text: err, cls: 'lose' }); }
    else if (m.t === 'clear') { refund(m.i); renderSeats(); renderCtx(); savePlayers(); }
    else if (m.t === 'leave') { refund(m.i); seat.pid = null; savePlayers(); renderSeats(); renderCtx(); }
  }
  function onGuestLeave(pid) {
    const p = S.players.find(x => x.id === pid);
    G.waits.forEach(w => w.pid === pid && w.end(undefined));
    if (p) { p.ready = p.wantSeat = false; log(`${p.name} s’est déconnecté`); toast(640, 380, `${p.name} s’est déconnecté`); }
    if (S.phase === 'betting') { S.seats.forEach((s, i) => { if (s.pid === pid) { refund(i); s.pid = null; } }); savePlayers(); renderSeats(); renderCtx(); }
  }
  function snapshot() {
    const cards = [];
    const add = (c, k) => { const t = c._to || c._p; if (t) cards.push({ id: c._id, code: c.classList.contains('up') ? c.dataset.code : null, x: t.x, y: t.y, rot: t.rot || 0, sc: t.sc || 1, z: +c.style.zIndex || 10, k }); };
    S.seats.forEach((s, i) => s.hands.forEach(h => h.els.forEach(c => add(c, 'p' + i))));
    S.dealer.els.forEach(c => add(c, 'd'));
    const st = S.settings, left = S.shoe.length - S.pos;
    return { t: 'state', phase: S.phase, turn: S.turn, name: S.dealerName, cards,
      ctx: S.ctx ? S.ctx.msg : '',
      players: S.players.filter(p => S.seats.some(s => s.pid === p.id) || (G.net && G.net.has(p.id))).map(p => ({ id: p.id, name: p.name, bank: p.bank, bot: p.bot, remote: !!p.remote, ready: !!p.ready })),
      seats: S.seats.map(s => ({ pid: s.pid, bet: s.bet, ins: s.ins, last: s.last ? { bet: s.last.bet } : null, hands: s.hands.map(h => ({ bet: h.bet, settled: h.settled, hidden: !!h.hidden, pill: h.pill ? { x: parseFloat(h.pill.style.left), y: parseFloat(h.pill.style.top), text: h.pill.textContent, cls: h.pill.className } : null })) })),
      dt: $('#dealerTotal').hidden ? null : { text: $('#dealerTotal').textContent, cls: $('#dealerTotal').className },
      set: { bjPays: st.bjPays, h17: st.h17, insurance: st.insurance, minBet: st.minBet, maxBet: st.maxBet, hole: st.hole, surrender: st.surrender },
      shoe: { left, total: S.total, cut: isFinite(S.cutAt) ? S.cutAt : null, pos: S.pos, disc: S.discards.length, no: S.shoeNo, hash: S.current ? S.current.hash : '' } };
  }
  async function startHost() {
    if (G.guest) return;
    return (G.hosting = G.hosting || openHost().catch(e => { G.hosting = null; throw e; }));
  }
  async function openHost() {
    const N = await import('./net.js?v=2');
    G.net = await N.host({ onHello, onMessage: onGuestMsg, onLeave: onGuestLeave });
    setInterval(() => { if (!G.net.count()) return; const s = snapshot(), j = JSON.stringify(s); if (j !== G.snap) { G.snap = j; G.net.all(s); } }, 120);
  }
  async function openInvite() {
    if (G.guest) return;
    openModal('<h2>Inviter un collègue</h2><p>Ouverture de la table en ligne…</p>');
    try { await startHost(); } catch (e) { openModal(`<h2>Inviter un collègue</h2><p class="bad">Impossible d’ouvrir la table : ${esc(e.message || e.type || e)}. Un réseau d’entreprise peut bloquer la connexion.</p>`); sessionStorage.removeItem('bj.table'); return; }
    const url = location.origin + location.pathname + '?table=' + G.net.id;
    openModal(`<h2>Inviter un collègue</h2><p>Envoyez ce lien. Il suffit d’un prénom pour rejoindre (6 invités max). Gardez cette page ouverte et au premier plan : c’est elle qui fait tourner la table.</p>
      <div class="inl"><input type="text" id="invUrl" readonly style="flex:1;min-width:200px" value="${esc(url)}"/><button class="btn gold" id="invCopy">Copier</button></div>
      <p>${G.net.count()} invité(s) connecté(s). Chacun a 1000 € de jetons fictifs. Connexion directe entre navigateurs : vos adresses IP sont échangées.</p>`, m => {
      m.querySelector('#invCopy').onclick = async e => { try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copié ✓'; } catch { m.querySelector('#invUrl').select(); } };
    });
  }
  // ---- guest side (everything received is untrusted: numbers are coerced, text is escaped)
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
  const safeMsg = s => esc(String(s ?? '').slice(0, 400)).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/&lt;span class=&quot;hint&quot;&gt;|&lt;\/span&gt;/g, '').replace(/&amp;(lt|gt|amp|quot|#39);/g, '&$1;');
  function openJoin(err) {
    let n = ''; try { n = localStorage.getItem('bj.name') || ''; } catch {}
    openModal(`<h2>Rejoindre la table</h2>${err ? `<p class="bad">${esc(err)}</p>` : '<p>On vous invite à une partie de blackjack (jetons fictifs).</p>'}
      <div class="inl"><input type="text" id="jn" maxlength="18" placeholder="Votre prénom" value="${esc(n)}"/><button class="btn gold" id="jgo">S’asseoir à la table</button></div>`, m => {
      const go = async () => {
        if (m.querySelector('#jgo').disabled) return;
        const name = m.querySelector('#jn').value.trim(); if (!name) { m.querySelector('#jn').focus(); return; }
        try { localStorage.setItem('bj.name', name); } catch {}
        m.querySelector('#jgo').disabled = true; m.querySelector('#jgo').textContent = 'Connexion…';
        try {
          const N = await import('./net.js?v=2');
          const net = await N.join(G.guest, name, { onMessage: onHostMsg, onClose: () => { G.pid = null; G.pending = null; openJoin('Connexion perdue avec l’hôte.'); } });
          G.net = net; G.pid = net.pid; closeModal(); if (G.pending) onHostMsg(G.pending);
        } catch (e) { openJoin(e.message); }
      };
      m.querySelector('#jgo').onclick = go; m.querySelector('#jn').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
  }
  function onHostMsg(m) {
    if (m.t === 'say') say(String(m.text).slice(0, 200), num(m.ms, 2000));
    else if (m.t === 'toast') toast(num(m.x), num(m.y), String(m.text).slice(0, 120), ['win', 'lose', 'big'].includes(m.cls) ? m.cls : 'info');
    else if (m.t === 'ask') askGuest(m);
    else if (m.t === 'cancel') { S.keymap = {}; G.asking = false; const ov = $('#overlay'); ov.hidden = true; ov.innerHTML = ''; setCtx('…'); }
    else if (m.t === 'cut') { S.current = { hash: String(m.hash).replace(/[^0-9a-f]/g, '') }; S.total = num(m.total, 312); askCut().then(r => G.net.send({ t: 'answer', id: m.id, v: r.frac })); }
    else if (m.t === 'state') { if (!G.pid || !G.built) { G.pending = m; return; } try { applyState(m); } catch (e) { console.error(e); } }
  }
  function askGuest(m) {
    G.asking = true;
    const bs = (Array.isArray(m.buttons) ? m.buttons : []).slice(0, 6).map(b => ({ label: String(b.label).slice(0, 60), value: String(b.value), key: /^[a-z]$/.test(b.key) ? b.key : undefined, cls: ['gold', 'green', 'red'].includes(b.cls) ? b.cls : '', disabled: !!b.disabled }));
    if (S.settings.sound) sfx.chip();
    ask(safeMsg(m.msg), bs).then(v => { G.asking = false; G.net.send({ t: 'answer', id: m.id, v }); });
  }
  function applyState(s) {
    const was = S.phase;
    S.phase = ['betting', 'deal', 'play', 'dealer', 'settle', 'shuffle', 'boot'].includes(s.phase) ? s.phase : 'deal';
    S.players = s.players.slice(0, 40).map(p => ({ id: String(p.id), name: String(p.name).slice(0, 18), bank: num(p.bank), bot: !!p.bot, remote: !!p.remote, ready: !!p.ready }));
    S.turn = s.turn ? { i: num(s.turn.i), hi: num(s.turn.hi) } : null;
    const pills = [];
    S.seats.forEach((seat, i) => {
      const r = s.seats[i];
      seat.pid = r.pid ? String(r.pid) : null; seat.bet = num(r.bet); seat.ins = num(r.ins); seat.last = r.last ? { bet: num(r.last.bet) } : null;
      seat.hands = r.hands.slice(0, 4).map(h => { if (h.pill) pills.push(h.pill); return { bet: num(h.bet), settled: !!h.settled, hidden: !!h.hidden, cards: [], els: [] }; });
    });
    Object.assign(S.settings, { minBet: num(s.set.minBet, 5), maxBet: num(s.set.maxBet, 1000), h17: !!s.set.h17, insurance: !!s.set.insurance, bjPays: ['3:2', '6:5', '1:1'].includes(s.set.bjPays) ? s.set.bjPays : '3:2' });
    $('#printBJ').textContent = 'BLACKJACK PAYE ' + S.settings.bjPays.replace(':', ' POUR ');
    $('#printRule').textContent = S.settings.h17 ? 'LE CROUPIER TIRE SUR 17 SOUPLE' : 'LE CROUPIER TIRE À 16 ET RESTE À TOUS LES 17';
    $('#printIns').textContent = S.settings.insurance ? '— ASSURANCE PAYE 2 POUR 1 —' : '';
    if (s.name) { S.dealerName = String(s.name).slice(0, 20); $('#dealerName').textContent = $('#dealerPlate').textContent = S.dealerName; }
    // cards: new ones come from the shoe, moved ones slide, missing ones go to the discard
    const seen = new Set(); let order = 0;
    s.cards.slice(0, 120).forEach(d => {
      const code = /^[A2-9TJQK][SHDC]$/.test(d.code) ? d.code : null, to = { x: num(d.x), y: num(d.y), rot: num(d.rot), sc: num(d.sc, 1) };
      seen.add(d.id);
      let c = G.cards.get(d.id);
      if (!c) {
        c = makeCard(code); G.cards.set(d.id, c); c._code = code; c._to = to; c.style.zIndex = num(d.z, 10); placeCard(c, SHOE.x - 44, SHOE.y + 6, -14);
        G.q = (G.q || Promise.resolve()).then(async () => { if (!c.isConnected) return; handTo('R', SHOE.x - 44, SHOE.y + 6); sfx.card(); await slideCard(c, c._to, 260, 'R'); if (code) flip(c, true); }).then(() => (order++, restHands())).catch(() => {});
      } else {
        if (code && !c._code) { const n = makeCard(code); n.style.zIndex = c.style.zIndex; placeCard(n, to.x, to.y, to.rot, to.sc); n._to = to; n._code = code; c.remove(); G.cards.set(d.id, n); requestAnimationFrame(() => flip(n, true)); c = n; }
        const o = c._to; if (Math.abs(o.x - to.x) + Math.abs(o.y - to.y) + Math.abs(o.rot - to.rot) > 1) { c._to = to; slideCard(c, to, 240); }
      }
    });
    const gone = [...G.cards].filter(([id]) => !seen.has(id));
    gone.forEach(([id, c], k) => { G.cards.delete(id); slideCard(c, { x: DISCARD.x, y: DISCARD.y, rot: 10, sc: .9 }, 420, k ? null : 'L').then(() => c.remove()); });
    if (gone.length) { sfx.card(); setTimeout(restHands, 700); }
    pillLayer().querySelectorAll('.total-pill:not(#dealerTotal)').forEach(p => p.remove());
    const cls = c => 'total-pill ' + ['bust', 'bj', 'win', 'lose', 'push'].filter(k => String(c).split(' ').includes(k)).join(' ');
    pills.forEach(d => { const p = pillEl(); p.style.left = num(d.x) + 'px'; p.style.top = num(d.y) + 'px'; p.textContent = String(d.text).slice(0, 30); p.className = cls(d.cls); });
    const dt = $('#dealerTotal'); dt.hidden = !s.dt;
    if (s.dt) { dt.textContent = String(s.dt.text).slice(0, 30); dt.className = cls(s.dt.cls); dt.style.left = '640px'; dt.style.top = (DEALER_Y + 64) + 'px'; }
    const sh = s.shoe, tot = num(sh.total, 312) || 312;
    if (G3) { G3.setShoe(num(sh.left) / tot, sh.cut != null && num(sh.pos) < num(sh.cut) ? Math.max(0, (num(sh.pos) + num(sh.left) - num(sh.cut)) / tot) : null); G3.setDiscard(num(sh.disc) / tot); }
    $('#shoeinfo').innerHTML = `Table en ligne<span>·</span>Sabot n°<b>${num(sh.no)}</b><span>·</span><b>${num(sh.left)}</b> cartes<span>·</span><span class="hash">🔒 ${String(sh.hash).replace(/[^0-9a-f]/g, '').slice(0, 12)}…</span>`;
    if (S.activeSeat < 0 || !S.seats[S.activeSeat] || S.seats[S.activeSeat].pid !== G.pid) S.activeSeat = S.seats.findIndex(x => x.pid === G.pid);
    if (S.phase === 'shuffle' && was !== 'shuffle') shuffleAnimation().then(() => { if (S.pileEl) { S.pileEl.remove(); S.pileEl = null; } });
    renderSeats();
    if (!G.asking) { S.ctx = { msg: safeMsg(s.ctx), buttons: [] }; renderCtx(); }
  }

  // ================================================================ boot
  // hook for voice / camera controls (controls.js)
  window.BJTable = {
    phase: () => S.phase,
    /** Returns the label of what was triggered, or null if the command does not apply now. */
    command(cmd) {
      if (!$('#modal').hidden) return null;
      if (S.phase === 'betting') {
        if (cmd === 'deal') { startRound(); return 'Distribuer'; }
        if (cmd === 'rebet') { rebet(1); return 'Remiser'; }
        return null;
      }
      const key = { hit: 'h', stand: 's', double: 'd', split: 'p', surrender: 'r', yes: 'y', no: 'n' }[cmd];
      const btn = key && S.keymap && S.keymap[key];
      if (!btn) return null;
      const b = (S.ctx && S.ctx.buttons || []).find(x => x.key === key);
      if (!b || b.disabled) return null;
      btn(); return b.label;
    },
    awaitingPlayer: () => !!(S.keymap && Object.keys(S.keymap).length),
  };

  (async function boot() {
    const hint = el('div', 'rotate-hint', 'Tournez l’appareil en paysage 📱↔'); stage.appendChild(hint);
    if (G.guest) { document.body.classList.add('guest'); openJoin(); } // the form must not wait for the 3D table
    setCtx('Installation de la table…');
    try { G3 = await (await import('./scene.js?v=6')).init({ stage, plane: $('#plane') }); arms.L.rest = G3.rest.L; arms.R.rest = G3.rest.R; SHOE.x = 935; DISCARD.x = 150; }
    catch (e) { console.warn('3D indisponible, table à plat', e); }
    if (G3) $('#planeTop').appendChild($('#dealerTotal'));
    buildArms(); buildSeats(); buildRack(); buildTray(); fit();
    await applySettings();
    renderSeats();
    setCtx('Le croupier prépare la table…');
    await changeDealer(true);
    G.built = true;
    if (G.guest) { if (G.pending && G.pid) onHostMsg(G.pending); return; }
    if (sessionStorage.getItem('bj.table')) startHost().catch(e => { console.warn(e); sessionStorage.removeItem('bj.table'); toast(640, 380, 'Table en ligne fermée : recréez un lien avec « Inviter »', 'lose'); });
    await wait(600);
    await newShoe();
    await enterBetting();
  })();
})();
