/* Real playing cards: thin curved sheets in the dealer's 3D space. They mirror the DOM cards of the 2D game
 * (position, face, stacking), which stay in the page but are not painted. */
import * as T from 'three';
const CW = 200, CH = 280, RANKS = 'A23456789TJQK', SUITS = 'SHDC';
const RED = '#c4121f', BLACK = '#15151a';

// ---------------------------------------------------------------- artwork (drawn here, unit suit shapes in [-1, 1])
const suitPath = {
  H: c => { c.moveTo(0, .95); c.bezierCurveTo(-.35, .5, -1, .1, -.98, -.42); c.bezierCurveTo(-.95, -1, -.2, -1.05, 0, -.42); c.bezierCurveTo(.2, -1.05, .95, -1, .98, -.42); c.bezierCurveTo(1, .1, .35, .5, 0, .95); },
  D: c => { c.moveTo(0, -1); c.quadraticCurveTo(.3, -.45, .76, 0); c.quadraticCurveTo(.3, .45, 0, 1); c.quadraticCurveTo(-.3, .45, -.76, 0); c.quadraticCurveTo(-.3, -.45, 0, -1); },
  S: c => { c.moveTo(0, -1); c.bezierCurveTo(.35, -.5, .98, -.15, .95, .33); c.bezierCurveTo(.92, .82, .28, .82, .1, .4); c.quadraticCurveTo(.12, .78, .42, .98); c.lineTo(-.42, .98); c.quadraticCurveTo(-.12, .78, -.1, .4); c.bezierCurveTo(-.28, .82, -.92, .82, -.95, .33); c.bezierCurveTo(-.98, -.15, -.35, -.5, 0, -1); },
  C: c => { c.arc(0, -.5, .44, 0, 7); c.moveTo(-.06, .2); c.arc(-.5, .2, .44, 0, 7); c.moveTo(.94, .2); c.arc(.5, .2, .44, 0, 7); c.moveTo(.12, -.15); c.quadraticCurveTo(.08, .75, .42, .98); c.lineTo(-.42, .98); c.quadraticCurveTo(-.08, .75, -.12, -.15); },
};
function suit(c, s, x, y, r, flip) { c.save(); c.translate(x, y); c.scale(r, flip ? -r : r); c.beginPath(); suitPath[s](c); c.fill(); c.restore(); }
const PIPS = { 2: [[0, 0], [0, 6]], 3: [[0, 0], [0, 3], [0, 6]], 4: [[-1, 0], [1, 0], [-1, 6], [1, 6]], 5: [[-1, 0], [1, 0], [0, 3], [-1, 6], [1, 6]], 6: [[-1, 0], [1, 0], [-1, 3], [1, 3], [-1, 6], [1, 6]], 7: [[-1, 0], [1, 0], [0, 1.5], [-1, 3], [1, 3], [-1, 6], [1, 6]], 8: [[-1, 0], [1, 0], [0, 1.5], [-1, 3], [1, 3], [0, 4.5], [-1, 6], [1, 6]], 9: [[-1, 0], [1, 0], [-1, 2], [1, 2], [0, 3], [-1, 4], [1, 4], [-1, 6], [1, 6]], 10: [[-1, 0], [1, 0], [0, 1], [-1, 2], [1, 2], [-1, 4], [1, 4], [0, 5], [-1, 6], [1, 6]] };
function courtHalf(c, r, s, red) {
  // a bust seen from the front, drawn in a 120 x 102 half frame (origin bottom centre)
  const A = red ? '#b8141f' : '#1d2f6f', B = '#e0ae3a', C = red ? '#1d2f6f' : '#8f1420', hair = { J: '#c98f3c', Q: '#7a4a22', K: '#5c4430' }[r], line = '#1a1410';
  c.lineWidth = 1.4; c.strokeStyle = line; c.lineJoin = 'round';
  const P = (f, d) => { c.beginPath(); d(); if (f) { c.fillStyle = f; c.fill(); } c.stroke(); };
  P(A, () => { c.moveTo(-58, 0); c.lineTo(-58, -14); c.quadraticCurveTo(-44, -38, -18, -42); c.lineTo(18, -42); c.quadraticCurveTo(44, -38, 58, -14); c.lineTo(58, 0); });
  P(B, () => { c.moveTo(-20, -42); c.lineTo(-30, 0); c.lineTo(30, 0); c.lineTo(20, -42); });
  P(C, () => { c.moveTo(-9, -40); c.lineTo(-13, 0); c.lineTo(13, 0); c.lineTo(9, -40); });
  c.fillStyle = B; for (let y = -32; y < 0; y += 9) { c.beginPath(); c.arc(0, y, 2.4, 0, 7); c.fill(); }
  for (const k of [-1, 1]) { c.fillStyle = B; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(k * (40 + i * 6), -18 + i * 6, 2, 0, 7); c.fill(); } P(null, () => { c.moveTo(k * 33, 0); c.quadraticCurveTo(k * 38, -22, k * 30, -38); }); }
  P(hair, () => { c.moveTo(-18, -78); c.quadraticCurveTo(-27, -62, -23, -44); c.quadraticCurveTo(-16, -38, -12, -44); c.lineTo(12, -44); c.quadraticCurveTo(16, -38, 23, -44); c.quadraticCurveTo(27, -62, 18, -78); c.closePath(); });
  P('#f3d9bd', () => { c.moveTo(-13, -76); c.lineTo(13, -76); c.quadraticCurveTo(16, -56, 8, -47); c.quadraticCurveTo(0, -41, -8, -47); c.quadraticCurveTo(-16, -56, -13, -76); });
  P(r === 'Q' ? '#fff' : B, () => { c.moveTo(-17, -44); c.quadraticCurveTo(0, -30, 17, -44); c.lineTo(14, -48); c.quadraticCurveTo(0, -36, -14, -48); c.closePath(); });
  if (r === 'K') P(hair, () => { c.moveTo(-13, -60); c.quadraticCurveTo(-12, -38, 0, -32); c.quadraticCurveTo(12, -38, 13, -60); c.quadraticCurveTo(6, -54, 0, -56); c.quadraticCurveTo(-6, -54, -13, -60); });
  c.fillStyle = line; for (const k of [-5.5, 5.5]) { c.beginPath(); c.ellipse(k, -67, 1.8, 1.3, 0, 0, 7); c.fill(); P(null, () => { c.moveTo(k - 3.6, -71); c.quadraticCurveTo(k, -73, k + 3.6, -71); }); }
  P(null, () => { c.moveTo(0, -67); c.lineTo(-1.8, -60); c.lineTo(1.4, -59.5); }); c.strokeStyle = '#a3252b'; c.lineWidth = 2; P(null, () => { c.moveTo(-3.6, -53.6); c.quadraticCurveTo(0, -52, 3.6, -53.6); }); c.strokeStyle = line; c.lineWidth = 1.4;
  if (r === 'J') { P(C, () => { c.moveTo(-20, -76); c.quadraticCurveTo(-18, -92, 2, -92); c.quadraticCurveTo(22, -92, 20, -76); c.quadraticCurveTo(0, -82, -20, -76); }); P(B, () => { c.moveTo(12, -88); c.quadraticCurveTo(30, -100, 36, -82); c.quadraticCurveTo(26, -86, 12, -84); }); }
  else {
    P(B, () => { c.moveTo(-19, -76); c.lineTo(-24, -96); c.lineTo(-11, -86); c.lineTo(0, -99); c.lineTo(11, -86); c.lineTo(24, -96); c.lineTo(19, -76); c.quadraticCurveTo(0, -81, -19, -76); });
    c.fillStyle = C; for (const [x, y] of [[-24, -96], [0, -99], [24, -96]]) { c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill(); c.stroke(); } c.beginPath(); c.arc(0, -84, 2.6, 0, 7); c.fill();
  }
  if (r === 'K') { P('#d7dbe2', () => { c.moveTo(38, -6); c.lineTo(38, -86); c.lineTo(41.5, -94); c.lineTo(45, -86); c.lineTo(45, -6); }); P(B, () => c.rect(31, -20, 21, 5)); }
  else if (r === 'Q') { P('#2d6b35', () => { c.moveTo(40, -4); c.quadraticCurveTo(46, -30, 40, -50); }); for (const a of [0, 1.26, 2.5, 3.77, 5]) P(red ? '#d8394a' : '#e7e0f5', () => c.arc(40 + Math.cos(a) * 5, -56 + Math.sin(a) * 5, 4.4, 0, 7)); P(B, () => c.arc(40, -56, 3, 0, 7)); }
  else { P('#8a5a2c', () => c.rect(39, -90, 3.6, 88)); P('#d7dbe2', () => { c.moveTo(34, -78); c.lineTo(40.8, -99); c.lineTo(47.6, -78); c.closePath(); }); }
}
function drawFace(c, r, s) {
  const red = s === 'H' || s === 'D', col = red ? RED : BLACK;
  const g = c.createLinearGradient(0, 0, CW, CH); g.addColorStop(0, '#fffefa'); g.addColorStop(1, '#f6f2e8'); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  const lab = { T: '10', J: 'V', Q: 'D', K: 'R' }[r] || r;
  const corner = () => { c.fillStyle = col; c.font = '700 41px Georgia, "Times New Roman", serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.save(); c.translate(23, 43); if (lab.length > 1) c.scale(.7, 1); c.fillText(lab, 0, 0); c.restore(); suit(c, s, 24, 69, 15); };
  const both = f => { f(); c.save(); c.translate(CW, CH); c.rotate(Math.PI); f(); c.restore(); };
  both(corner); c.fillStyle = col;
  if (r === 'A') { suit(c, s, 100, 140, s === 'S' ? 56 : 46); if (s === 'S') { c.fillStyle = '#f6f2e8'; suit(c, s, 100, 138, 25); c.fillStyle = col; suit(c, s, 100, 138, 19); } }
  else if ('JQK'.includes(r)) {
    const x = 40, y = 34, w = 120, h = 212; c.fillStyle = '#fbf3df'; c.fillRect(x, y, w, h);
    both(() => { c.save(); c.beginPath(); c.rect(x, y, w, h / 2); c.clip(); c.translate(100, 140); courtHalf(c, r, s, red); c.restore(); });
    c.strokeStyle = '#1a1410'; c.lineWidth = 2; c.strokeRect(x, y, w, h); c.beginPath(); c.moveTo(x, 140); c.lineTo(x + w, 140); c.stroke(); c.fillStyle = col; both(() => suit(c, s, 58, 54, 12));
  } else for (const [px, py] of PIPS[r === 'T' ? 10 : +r]) suit(c, s, 100 + px * 33, 54 + py * (172 / 6), 18, py > 3);
}
function drawBack(c) {
  c.fillStyle = '#fdfaf2'; c.fillRect(0, 0, CW, CH); c.save(); c.beginPath(); c.roundRect(11, 11, CW - 22, CH - 22, 7); c.fillStyle = '#8c1220'; c.fill(); c.clip();
  c.lineWidth = 1.2; c.strokeStyle = 'rgba(255,225,200,.5)'; for (let i = -CH; i < CW + CH; i += 13) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + CH, CH); c.moveTo(i, 0); c.lineTo(i - CH, CH); c.stroke(); }
  c.fillStyle = 'rgba(255,225,200,.42)'; for (let y = 6.5; y < CH; y += 13) for (let x = (Math.round(y / 13) % 2) * 6.5; x < CW; x += 13) { c.beginPath(); c.arc(x, y, 1.5, 0, 7); c.fill(); }
  c.restore(); c.strokeStyle = '#f3dfb8'; c.lineWidth = 2; c.beginPath(); c.roundRect(18, 18, CW - 36, CH - 36, 5); c.stroke();
  c.beginPath(); c.ellipse(100, 140, 40, 52, 0, 0, 7); c.fillStyle = '#6f0c18'; c.fill(); c.stroke(); c.fillStyle = '#f3dfb8'; suit(c, 'S', 100, 140, 24);
}

export function createCards({ P, K, layer, renderer }) {
  const cv = document.createElement('canvas'); cv.width = CW * 13; cv.height = CH * 5; const c = cv.getContext('2d');
  const cell = (i, j, f) => { c.save(); c.translate(i * CW, j * CH); c.beginPath(); c.rect(0, 0, CW, CH); c.clip(); f(); c.restore(); };
  [...SUITS].forEach((s, j) => [...RANKS].forEach((r, i) => cell(i, j, () => drawFace(c, r, s))));
  cell(0, 4, () => drawBack(c)); cell(1, 4, () => { c.fillStyle = '#f5c400'; c.fillRect(0, 0, CW, CH); }); cell(2, 4, () => { c.fillStyle = '#fbf8f0'; c.fillRect(0, 0, CW, CH); });
  const atlas = new T.CanvasTexture(cv); atlas.colorSpace = T.NoColorSpace; atlas.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const w = 72 * K, h = 101 * K, geo = new T.PlaneGeometry(w, h, 10, 8); geo.rotateX(-Math.PI / 2);
  const scene = new T.Scene(), shadows = new T.Scene(), live = new Map();
  const VS = `uniform float phi,curl,lift,shade;uniform vec2 size;varying vec2 u;varying vec3 wp;varying float hh;
    void main(){u=uv;vec3 p=position;float a=p.x/size.x*2.,b=p.z/size.y*2.;float bend=curl*(a*a*.6+b*b*.4);
      vec3 q=vec3(p.x*cos(phi)-bend*sin(phi),p.x*sin(phi)+bend*cos(phi),p.z);q.y+=lift+abs(sin(phi))*size.x*.5;
      vec4 m=modelMatrix*vec4(q,1.);hh=max(m.y,0.);if(shade>.5){m.x+=hh*.12;m.z+=hh*.25+.0015;m.y=0.;}wp=m.xyz;gl_Position=projectionMatrix*viewMatrix*m;}`;
  const mask = 'vec2 d=abs(u-.5)*vec2(72.,101.)-vec2(36.,50.5)+5.;float sd=length(max(d,0.))+min(max(d.x,d.y),0.)-5.;float al=1.-smoothstep(-fwidth(sd),0.,sd);';
  const mat = () => new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, depthWrite: true, toneMapped: false, vertexShader: VS,
    uniforms: { m: { value: atlas }, f: { value: new T.Vector2() }, k: { value: new T.Vector2(0, 4) }, phi: { value: Math.PI }, curl: { value: 0 }, lift: { value: 0 }, shade: { value: 0 }, size: { value: new T.Vector2(w, h) }, hl: { value: 0 } },
    fragmentShader: `uniform sampler2D m;uniform vec2 f,k;uniform float hl;varying vec2 u;varying vec3 wp;varying float hh;
      void main(){${mask}if(al<.02)discard;bool fr=gl_FrontFacing;vec2 q=u;vec2 c=fr?f:k;if(!fr)q.x=1.-q.x;q.y=1.-q.y;q=clamp(q,.004,.996);
        vec2 t=(c+q)/vec2(13.,5.);t.y=1.-t.y;vec3 col=texture2D(m,t).rgb;vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));if(n.y<0.)n=-n;
        vec3 v=normalize(cameraPosition-wp),l=normalize(vec3(.15,1.,.35));float di=max(dot(n,l),0.),sp=pow(max(dot(n,normalize(l+v)),0.),26.);
        col=col*(.42+.53*di)+vec3(1.,.95,.86)*sp*.10;col*=1.-.45*smoothstep(-1.1,-.1,sd);col=mix(col,vec3(1.,.83,.1),hl*smoothstep(-3.2,-1.6,sd));gl_FragColor=vec4(col,al);}` });
  const shMat = u => new T.ShaderMaterial({ side: T.DoubleSide, depthTest: false, depthWrite: false, blending: T.NoBlending, vertexShader: VS, uniforms: { ...u, shade: { value: 1 } },
    fragmentShader: `varying vec2 u;varying float hh;void main(){${mask}if(al<.3)discard;gl_FragColor=vec4(0.,0.,0.,mix(1.,.25,clamp(hh/.12,0.,1.)));}` });
  function make(e) {
    const n = e._pile || 1, g = new T.Group(), ms = [];
    for (let i = 0; i < n; i++) {
      const a = new T.Mesh(geo, mat()); a.frustumCulled = false; g.add(a); ms.push(a);
      const code = e.dataset.code; if (code) a.material.uniforms.f.value.set(RANKS.indexOf(code[0]), SUITS.indexOf(code[1])); else a.material.uniforms.f.value.set(2, 4);
      if (e.classList.contains('cutcard')) { a.material.uniforms.f.value.set(1, 4); a.material.uniforms.k.value.set(1, 4); }
      if (n > 1) { a.position.set((Math.random() - .5) * .0016, i * .0011, (Math.random() - .5) * .0016); a.rotation.y = (Math.random() - .5) * .03; }
    }
    const s = new T.Mesh(geo, shMat(ms[ms.length - 1].material.uniforms)); s.frustumCulled = false; scene.add(g); shadows.add(s);
    return { g, ms, s, up: e.classList.contains('up') ? 1 : 0, curl: 0, x: 0, y: 0, sp: 0, seen: 0 };
  }
  let stamp = 0;
  function sync(dt) {
    stamp++;
    const els = [...layer.children].filter(e => e.classList.contains('card') && e._p).sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0));
    els.forEach((e, rank) => {
      let o = live.get(e); if (!o) { live.set(e, o = make(e)); o.x = e._p.x; o.y = e._p.y; }
      const p = e._p, up = e.classList.contains('up') ? 1 : 0; o.seen = stamp;
      o.up += T.MathUtils.clamp(up - o.up, -dt / .42, dt / .42); const t = o.up * o.up * (3 - 2 * o.up), air = Math.sin(t * Math.PI);
      const v = Math.hypot(p.x - o.x, p.y - o.y) / Math.max(dt, .004); o.x = p.x; o.y = p.y; o.sp += (v - o.sp) * (1 - Math.exp(-dt * 10));
      o.curl += (Math.min(.0055, o.sp * .000008) + air * .009 + .0009 - o.curl) * (1 - Math.exp(-dt * 16));
      o.g.position.copy(P(p.x, p.y, .0012 + rank * .00045)); o.g.rotation.y = -(p.rot || 0) * Math.PI / 180; o.g.scale.setScalar(p.sc || 1);
      o.ms.forEach((m, i) => { const u = m.material.uniforms; u.phi.value = Math.PI * (1 - t); u.curl.value = o.ms.length > 1 ? .0004 : o.curl; u.lift.value = (e._lift || 0) * K * .8 + air * .006; u.hl.value = e.classList.contains('hl') ? 1 : 0; m.renderOrder = rank * 20 + i; });
      o.s.position.copy(o.g.position); o.s.position.y = o.ms.length * .0011; o.s.rotation.copy(o.g.rotation); o.s.scale.copy(o.g.scale); o.s.renderOrder = rank;
    });
    for (const [e, o] of live) if (o.seen !== stamp) { scene.remove(o.g); shadows.remove(o.s); o.ms.forEach(m => m.material.dispose()); o.s.material.dispose(); live.delete(e); }
    return els.length;
  }
  return { scene, shadows, sync };
}
