/* Blackjack engine — pure logic, no DOM.
 * Randomness: crypto.getRandomValues (CSPRNG fed by OS entropy), unbiased
 * integers by rejection sampling. Never Math.random. */
'use strict';
(function (root) {
  // ---------------------------------------------------------------- RNG
  const pool = new Uint32Array(256);
  let pi = pool.length;
  function u32() {
    if (pi >= pool.length) { crypto.getRandomValues(pool); pi = 0; }
    return pool[pi++];
  }
  /** Uniform integer in [0, n) without modulo bias. */
  function randInt(n) {
    if (!(n > 0) || n > 0x100000000) throw new RangeError('randInt ' + n);
    const limit = 0x100000000 - (0x100000000 % n);
    let x;
    do { x = u32(); } while (x >= limit);
    return x % n;
  }
  /** Uniform float in [0,1) with 53 bits of entropy. */
  function randFloat() { return ((u32() >>> 5) * 67108864 + (u32() >>> 6)) / 9007199254740992; }
  function randHex(bytes) {
    const a = new Uint8Array(bytes); crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }
  function pick(arr) { return arr[randInt(arr.length)]; }

  // ---------------------------------------------------------------- Cards
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { T: '10' };
  const rankOf = c => c[0];
  const suitOf = c => c[1];
  const isRed = c => c[1] === 'H' || c[1] === 'D';
  const label = c => (RANK_LABEL[c[0]] || c[0]) + SUIT_SYM[c[1]];
  function cardValue(c) {
    const r = c[0];
    if (r === 'A') return 1;
    if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
    return +r;
  }
  function freshShoe(decks) {
    const out = [];
    for (let d = 0; d < decks; d++) for (const s of SUITS) for (const r of RANKS) out.push(r + s);
    return out;
  }

  // ---------------------------------------------------------------- Shuffles
  /** Fisher–Yates: every one of the n! orders is equally likely. */
  function fisherYates(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = randInt(i + 1);
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function binomialHalf(n) { let k = 0; for (let i = 0; i < n; i++) k += u32() & 1; return k; }
  /** One riffle, Gilbert–Shannon–Reeds model (how real hands riffle). */
  function riffle(a) {
    const k = binomialHalf(a.length);
    const L = a.slice(0, k), R = a.slice(k), out = [];
    let i = 0, j = 0;
    while (i < L.length || j < R.length) {
      const l = L.length - i, r = R.length - j;
      out.push(randInt(l + r) < l ? L[i++] : R[j++]);
    }
    return out;
  }
  /** Strip cut: pull small packets off the top, restack them reversed. */
  function strip(a) {
    const out = []; let i = 0;
    while (i < a.length) {
      const p = Math.min(a.length - i, 4 + randInt(18));
      out.unshift(...a.slice(i, i + p)); i += p;
    }
    return out;
  }
  /** Casino-style physical shuffle of a multi-deck shoe (enough riffles to mix ~312 cards). */
  function physicalShuffle(a) {
    const steps = [];
    for (let i = 0; i < 8; i++) { a = riffle(a); steps.push('riffle'); }
    a = strip(a); steps.push('strip');
    for (let i = 0; i < 5; i++) { a = riffle(a); steps.push('riffle'); }
    a = strip(a); steps.push('strip');
    a = riffle(a); steps.push('riffle');
    return { cards: a, steps };
  }
  function cutAt(a, idx) { return a.slice(idx).concat(a.slice(0, idx)); }

  async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  const commitString = (salt, order) => salt + '|' + order.join(' ');

  // ---------------------------------------------------------------- Hands
  function handValue(cards) {
    let t = 0, aces = 0;
    for (const c of cards) { const v = cardValue(c); t += v; if (v === 1) aces++; }
    let soft = false;
    if (aces && t + 10 <= 21) { t += 10; soft = true; }
    return { total: t, soft };
  }
  const isNatural = cards => cards.length === 2 && handValue(cards).total === 21;
  function handText(cards) {
    const v = handValue(cards);
    if (isNatural(cards)) return 'Blackjack';
    if (v.total > 21) return v.total + ' — sauté';
    return v.soft && v.total < 21 ? (v.total - 10) + '/' + v.total : String(v.total);
  }
  function dealerMustHit(cards, h17) {
    const v = handValue(cards);
    return v.total < 17 || (h17 && v.total === 17 && v.soft);
  }
  const hiLo = c => { const v = cardValue(c); return v >= 2 && v <= 6 ? 1 : (v === 10 || v === 1) ? -1 : 0; };

  // ---------------------------------------------------------------- Side bets
  /** Perfect Pairs on the player's first two cards. */
  function perfectPairs(c1, c2) {
    if (rankOf(c1) !== rankOf(c2)) return null;
    if (suitOf(c1) === suitOf(c2)) return { name: 'Paire parfaite', mult: 25 };
    if (isRed(c1) === isRed(c2)) return { name: 'Paire de couleur', mult: 12 };
    return { name: 'Paire mixte', mult: 6 };
  }
  const STRAIGHT_IDX = { A: 1, T: 10, J: 11, Q: 12, K: 13 };
  /** 21+3: the player's two cards + dealer up card as a 3-card poker hand. */
  function twentyOnePlus3(c1, c2, up) {
    const cs = [c1, c2, up];
    const flush = cs.every(c => suitOf(c) === suitOf(c1));
    const trips = cs.every(c => rankOf(c) === rankOf(c1));
    const n = cs.map(c => STRAIGHT_IDX[rankOf(c)] || +rankOf(c)).sort((a, b) => a - b);
    const seq = a => a[1] === a[0] + 1 && a[2] === a[1] + 1;
    const straight = !trips && (seq(n) || (n[0] === 1 && n[1] === 12 && n[2] === 13));
    if (trips && flush) return { name: 'Brelan couleur', mult: 100 };
    if (straight && flush) return { name: 'Quinte flush', mult: 40 };
    if (trips) return { name: 'Brelan', mult: 30 };
    if (straight) return { name: 'Suite', mult: 10 };
    if (flush) return { name: 'Couleur', mult: 5 };
    return null;
  }

  // ---------------------------------------------------------------- Basic strategy
  /** Multi-deck basic strategy. Returns 'H','S','D','P' or 'R', already
   * falling back to a legal move when the ideal one is not allowed. */
  function strategy(cards, up, o) {
    const dv = cardValue(up) === 1 ? 11 : cardValue(up);
    const { total, soft } = handValue(cards);
    const two = cards.length === 2;
    if (two && o.canSplit && cardValue(cards[0]) === cardValue(cards[1])) {
      const p = cardValue(cards[0]);
      let split = false;
      switch (p) {
        case 1: split = true; break;
        case 8: split = !(o.enhc && dv >= 10); break;
        case 9: split = [2, 3, 4, 5, 6, 8, 9].includes(dv); break;
        case 7: split = dv <= 7; break;
        case 6: split = o.das ? dv <= 6 : dv >= 3 && dv <= 6; break;
        case 4: split = o.das && (dv === 5 || dv === 6); break;
        case 2: case 3: split = o.das ? dv <= 7 : dv >= 4 && dv <= 7; break;
        default: split = false;
      }
      if (split) return 'P';
    }
    if (two && o.canSurrender && !soft) {
      if (total === 16 && dv >= 9) return 'R';
      if (total === 15 && (dv === 10 || (o.h17 && dv === 11))) return 'R';
      if (total === 17 && o.h17 && dv === 11) return 'R';
    }
    const D = (cond, fb) => (cond && o.canDouble ? 'D' : fb);
    if (soft) {
      if (total >= 20) return 'S';
      if (total === 19) return D(o.h17 && dv === 6, 'S');
      if (total === 18) {
        if (dv <= 6) return D(dv >= 3 || o.h17, 'S');
        return dv <= 8 ? 'S' : 'H';
      }
      if (total === 17) return D(dv >= 3 && dv <= 6, 'H');
      if (total >= 15) return D(dv >= 4 && dv <= 6, 'H');
      if (total >= 13) return D(dv >= 5 && dv <= 6, 'H');
      return 'H';
    }
    if (total >= 17) return 'S';
    if (total >= 13) return dv <= 6 ? 'S' : 'H';
    if (total === 12) return dv >= 4 && dv <= 6 ? 'S' : 'H';
    if (total === 11) return D(o.enhc ? dv <= 9 : dv <= 10 || o.h17, 'H');
    if (total === 10) return D(dv <= 9, 'H');
    if (total === 9) return D(dv >= 3 && dv <= 6, 'H');
    return 'H';
  }

  root.BJ = {
    u32, randInt, randFloat, randHex, pick,
    RANKS, SUITS, SUIT_SYM, rankOf, suitOf, isRed, label, cardValue, freshShoe,
    fisherYates, riffle, strip, physicalShuffle, cutAt, sha256Hex, commitString,
    handValue, isNatural, handText, dealerMustHit, hiLo,
    perfectPairs, twentyOnePlus3, strategy,
  };
})(typeof window !== 'undefined' ? window : globalThis);
