/* Online table over WebRTC (PeerJS public broker for the handshake only).
 * The host's browser runs the game; guests receive a snapshot and send requests. */
const load = () => new Promise((ok, ko) => {
  if (window.Peer) return ok();
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js'; s.crossOrigin = 'anonymous';
  s.onload = ok; s.onerror = () => ko(new Error('PeerJS inaccessible')); document.head.appendChild(s);
});
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

export async function host({ onHello, onMessage, onLeave }) {
  await load();
  let id = sessionStorage.getItem('bj.table'); if (!id) { id = hex(10); sessionStorage.setItem('bj.table', id); }
  const conns = new Map(); // pid -> connection
  // after a reload the broker may hold our previous id for a while: keep trying so the link stays valid
  let peer;
  for (let k = 0; ; k++) {
    peer = new window.Peer('bjt-' + id);
    try {
      await new Promise((ok, ko) => { const t = setTimeout(() => ko(new Error('délai dépassé')), 15000); peer.once('open', () => { clearTimeout(t); ok(); }); peer.once('error', e => { clearTimeout(t); ko(e); }); });
      break;
    } catch (e) { peer.destroy(); if (e.type !== 'unavailable-id' || k > 20) throw e; await new Promise(r => setTimeout(r, 3000)); }
  }
  peer.on('error', e => console.warn('peer', e.type)); peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 1500); });
  peer.on('connection', c => {
    let pid = null, seen = Date.now();
    const bye = () => { clearInterval(iv); if (pid && conns.get(pid) === c) { conns.delete(pid); onLeave(pid); } };
    const iv = setInterval(() => { if (Date.now() - seen > 20000) { c.close(); bye(); } }, 4000);
    c.on('data', m => {
      seen = Date.now();
      if (!m || typeof m !== 'object') return;
      if (m.t === 'ping') return;
      if (!pid) {
        if (m.t !== 'hello') return;
        if (conns.size >= 6) { c.send({ t: 'full' }); return; }
        pid = onHello(String(m.name || '').trim().slice(0, 18) || 'Invité', String(m.token || '').slice(0, 64));
        const old = conns.get(pid); conns.set(pid, c); if (old) old.close();
        c.send({ t: 'welcome', pid });
      } else onMessage(pid, m);
    });
    c.on('close', bye); c.on('error', bye);
  });
  return { id, has: pid => conns.has(pid), count: () => conns.size, send: (pid, m) => { const c = conns.get(pid); if (c && c.open) c.send(m); }, all: m => conns.forEach(c => c.open && c.send(m)) };
}

export async function join(id, name, { onMessage, onClose }) {
  await load();
  let token; try { token = localStorage.getItem('bj.token'); if (!token) { token = hex(16); localStorage.setItem('bj.token', token); } } catch { token = hex(16); }
  const peer = new window.Peer();
  return new Promise((ok, fail) => {
    let up = false;
    const ko = e => { if (!up) peer.destroy(); fail(e); };
    const t = setTimeout(() => ko(new Error('Table introuvable ou réseau bloqué.')), 20000);
    peer.on('error', e => { clearTimeout(t); ko(new Error(e.type === 'peer-unavailable' ? 'Cette table est fermée (l’hôte doit garder sa page ouverte).' : 'Connexion impossible (' + e.type + ').')); });
    peer.on('open', () => {
      const c = peer.connect('bjt-' + id, { reliable: true });
      c.on('open', () => { c.send({ t: 'hello', name, token }); setInterval(() => c.open && c.send({ t: 'ping' }), 5000); });
      c.on('data', m => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'welcome') { clearTimeout(t); up = true; ok({ pid: String(m.pid), send: x => c.open && c.send(x) }); }
        else if (m.t === 'full') { clearTimeout(t); ko(new Error('La table est complète.')); }
        else onMessage(m);
      });
      c.on('close', () => { if (up) { up = false; peer.destroy(); onClose(); } });
    });
  });
}
