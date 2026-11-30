/* Photographic dealer. A generated photograph (the person does not exist) is the table, and its own
 * forearms and hands are cut out and articulated like a puppet. The 2D game keeps its 1280x760 plane
 * coordinates; that plane is laid on the photographed felt with a camera solved from the photo.
 * Layers: #sceneBack (photo, shoe) < #plane (DOM cards, chips) < #sceneFront (arms). */
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const W = 1280, H = 760, K = 0.00142;           // metres per plane unit
const PW = 2048, PH = 1152, F = H / PH, OX = (PW - W / F) / 2; // photo pixels, cover-fitted on the stage
const P = (x, y, h = 0) => new T.Vector3((x - 640) * K, h, (y - 150) * K);
const clamp = T.MathUtils.clamp, lerp = T.MathUtils.lerp;
const asset = f => new URL('assets/' + f, import.meta.url).href;
const toPhoto = p => ({ x: p.x / F + OX, y: p.y / F });

// e elbow, w wrist, t fingertips, box = crop of the arm cut-out, all in photo pixels
const DEALERS = [
  { file: 'woman', eyes: [1006, 186, 1080, 184], mouth: [1045, 264], body: [1047, 420], rail: 768,
    L: { img: 'R', box: [748, 559, 984, 915], e: [778, 672], w: [862, 742], t: [912, 900] }, R: { img: 'L', box: [1113, 559, 1340, 910], e: [1322, 672], w: [1226, 742], t: [1166, 900] } },
  { file: 'man', eyes: [920, 166, 990, 165], mouth: [956, 249], body: [955, 430], rail: 768,
    L: { img: 'R', box: [584, 539, 807, 889], e: [618, 655], w: [690, 742], t: [735, 872] }, R: { img: 'L', box: [1140, 539, 1351, 886], e: [1322, 655], w: [1262, 735], t: [1210, 866] } },
];

export async function init({ stage, plane }) {
  const front = document.getElementById('sceneFront'), back = document.getElementById('sceneBack');
  const R = new T.WebGLRenderer({ canvas: front, alpha: true, antialias: true, preserveDrawingBuffer: true });
  R.autoClear = false; R.setClearColor(0, 0); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .7;
  const cam = new T.PerspectiveCamera(28.437, W / H, .1, 60);
  cam.position.set(0, .68537, 2.28443); cam.rotation.x = -.21007; cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const VP = new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const project = (x, y, h = 0) => { const v = P(x, y, h).project(cam); return { x: (v.x * .5 + .5) * W, y: (-v.y * .5 + .5) * H }; };
  function unproject(sx, sy) { const d = new T.Vector3(sx / W * 2 - 1, 1 - sy / H * 2, .5).unproject(cam).sub(cam.position); const k = -cam.position.y / d.y; return { x: (cam.position.x + d.x * k) / K + 640, y: (cam.position.z + d.z * k) / K + 150 }; }

  // ---- CSS plane -> screen homography, identical to the camera's projection
  {
    const toWorld = new T.Matrix4().set(K, 0, 0, -640 * K, 0, 0, 0, 0, 0, K, 0, -150 * K, 0, 0, 0, 1);
    const view = new T.Matrix4().set(W / 2, 0, 0, W / 2, 0, -H / 2, 0, H / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    const e = view.multiply(VP).multiply(toWorld).elements, s = 1 / e[15];
    const c = (i, j) => e[i * 4 + j] * s;
    var planeMatrix = `matrix3d(${[c(0, 0), c(0, 1), 0, c(0, 3), c(1, 0), c(1, 1), 0, c(1, 3), 0, 0, 1, 0, c(3, 0), c(3, 1), 0, c(3, 3)].map(v => v.toFixed(9)).join(',')})`;
  }


  const tl = new T.TextureLoader();
  const tex = f => tl.loadAsync(asset(f)).then(t => { t.colorSpace = T.NoColorSpace; t.anisotropy = 4; return t; });
  const pm = new T.PMREMGenerator(R);
  const bs = new T.Scene(); bs.environment = pm.fromScene(new RoomEnvironment(), .04).texture; bs.environmentIntensity = .35;
  { const l = new T.DirectionalLight(0xfff0dd, 1.6); l.position.set(.4, 2, 1.5); bs.add(l); }
  const canvasTex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.colorSpace = T.SRGBColorSpace; return t; };

  // ---- shoe (clear acrylic), discard holder, chip tray
  const acrylic = new T.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .16, roughness: .05, clearcoat: 1, side: T.DoubleSide, depthWrite: false });
  const black = new T.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: .3, clearcoat: .6 });
  const paper = canvasTex(256, 8, (c, w, h) => { for (let i = 0; i < w; i++) { c.fillStyle = i % 2 ? '#f4efe4' : '#a9a193'; c.fillRect(i, 0, 1, h); } });
  const cardEdge = new T.MeshStandardMaterial({ map: paper, roughness: .8 });
  const box = (w, h, d, m, r = 0) => { const b = new T.Mesh(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), m); return b; };
  const shoe = new T.Group(); shoe.position.copy(P(935, 198)); shoe.rotation.y = .24; bs.add(shoe);
  const L = .25, ww = .105;
  const slope = new T.Group(); slope.rotation.z = .22; slope.position.y = .012; shoe.add(slope);
  for (const z of [-ww / 2, ww / 2]) { const s = box(L, .105, .004, acrylic); s.position.set(L / 2, .052, z); slope.add(s); }
  const floor = box(L, .004, ww, black); floor.position.set(L / 2, 0, 0); slope.add(floor);
  const mouth = box(.014, .1, ww, black, .004); mouth.position.set(0, .05, 0); slope.add(mouth);
  const lip = box(.05, .006, ww, black, .002); lip.position.set(-.02, .004, 0); shoe.add(lip);
  const rear = box(.01, .07, ww, black); rear.position.set(L * .96, .03, 0); shoe.add(rear);
  const stack = box(1, .088, ww * .82, [0, 1, 2, 3, 4, 5].map(() => cardEdge)); stack.position.y = .05; slope.add(stack);
  const cutM = box(.004, .094, ww * .84, new T.MeshStandardMaterial({ color: 0xf2c400 })); cutM.position.y = .05; slope.add(cutM);
  const disc = new T.Group(); disc.position.copy(P(150, 196)); disc.rotation.y = -.17; bs.add(disc);
  const base = box(.15, .006, .115, black, .002); disc.add(base);
  for (const x of [-.073, .073]) { const s = box(.004, .11, .115, acrylic); s.position.set(x, .055, 0); disc.add(s); }
  { const s = box(.15, .11, .004, acrylic); s.position.set(0, .055, -.056); disc.add(s); }
  const dStack = box(.125, 1, .09, [0, 1, 2, 3, 4, 5].map(i => i === 2 ? new T.MeshStandardMaterial({ color: 0x8e1422, roughness: .5 }) : new T.MeshStandardMaterial({ color: 0xe9e2d2, roughness: .8 }))); disc.add(dStack);

  let dirty = true;
  const last = {};
  function setShoe(frac, cut) { if (last.s === frac && last.c === cut) return; last.s = frac; last.c = cut; const l = Math.max(.001, L * .86 * frac); stack.scale.x = l; stack.position.x = .01 + l / 2; stack.visible = frac > .003; cutM.visible = cut != null; cutM.position.x = .01 + L * .86 * (cut ?? 0); dirty = true; }
  function setDiscard(frac) { if (last.d === frac) return; last.d = frac; const h = Math.max(.001, .095 * frac); dStack.scale.y = h; dStack.position.y = .003 + h / 2; dStack.visible = frac > .002; dirty = true; }
  setShoe(0, null); setDiscard(0);


  // ================================================================ photo layer: breathing, blinking, speech
  const ortho = new T.OrthographicCamera(OX, OX + W / F, 0, PH, -10, 10); // photo pixels, y down
  const u = { m: { value: null }, eyes: { value: new T.Vector4() }, mouth: { value: new T.Vector2() }, body: { value: new T.Vector2() }, rail: { value: 768 }, blink: { value: 0 }, jaw: { value: 0 }, br: { value: 0 }, sway: { value: new T.Vector2() } };
  const photo = new T.Mesh(new T.PlaneGeometry(PW, PH), new T.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide,
    vertexShader: 'varying vec2 p;void main(){p=vec2(position.x+1024.,position.y+576.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 p;uniform sampler2D m;uniform vec4 eyes;uniform vec2 mouth,body,sway;uniform float rail,blink,jaw,br;
      float g(vec2 d,vec2 r){d/=r;return exp(-dot(d,d));}
      vec3 at(vec2 q){return texture2D(m,vec2(q.x/2048.,1.-q.y/1152.)).rgb;}
      vec2 lid(vec2 q,vec2 e){vec2 d=q-e;float w=1.-smoothstep(.55,1.,abs(d.x)/25.);float top=-15.,bot=8.;
        if(d.y>top&&d.y<bot){float edge=mix(-8.,6.,blink);float s=d.y<edge?mix(top,-8.,(d.y-top)/(edge-top)):d.y;q.y=mix(q.y,e.y+s,w*step(.01,blink));}return q;}
      void main(){vec2 q=p;
        float head=g(q-vec2(mouth.x,mouth.y-60.),vec2(120.,170.));
        q-=sway*head; float keep=smoothstep(rail-70.,rail-130.,q.y);
        q.y+=br*g(q-body,vec2(190.,150.))*keep;
        q=lid(q,eyes.xy);q=lid(q,eyes.zw);
        vec2 d=q-mouth; float below=smoothstep(-2.,10.,d.y); q.y-=jaw*below*g(d-vec2(0.,16.),vec2(46.,34.));
        vec3 c=at(q);
        float open=jaw*.16*g(d-vec2(0.,1.+jaw*.4),vec2(17.,.8+jaw*.55)); c=mix(c,vec3(.17,.05,.05),clamp(open,0.,.85));
        gl_FragColor=vec4(c,1.);}`,
  }));
  photo.position.set(PW / 2, PH / 2, 0);
  const ps = new T.Scene(); ps.add(photo);

  // ================================================================ arms: 2D skinned cut-outs
  const fs = new T.Scene(), GX = 22, GY = 34;
  const hands = { L: { p: { x: 0, y: 0 }, g: { x: 0, y: 0 } }, R: { p: { x: 0, y: 0 }, g: { x: 0, y: 0 } } };
  function makeArm(t, a, rail) {
    const [x0, y0, x1, y1] = a.box, n = (GX + 1) * (GY + 1), rest = new Float32Array(n * 2), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
    for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) { const k = j * (GX + 1) + i; rest[k * 2] = lerp(x0, x1, i / GX); rest[k * 2 + 1] = lerp(y0, y1, j / GY); uv[k * 2] = i / GX; uv[k * 2 + 1] = 1 - j / GY; if (i < GX && j < GY) idx.push(k, k + 1, k + GX + 1, k + 1, k + GX + 2, k + GX + 1); }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('uv', new T.BufferAttribute(uv, 2)); geo.setIndex(idx);
    const base = { uniforms: { m: { value: t }, rail: { value: rail } }, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide };
    const vs = off => `varying vec2 u;varying float y;void main(){u=uv;vec3 q=position+vec3(${off});y=q.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);}`;
    const sh = new T.Mesh(geo, new T.ShaderMaterial({ ...base, vertexShader: vs('0.,11.,0.'), fragmentShader: 'varying vec2 u;varying float y;uniform sampler2D m;uniform float rail;void main(){float a=0.;for(int i=0;i<20;i++){float r=sqrt(float(i)/20.)*.05,t=float(i)*2.4;a+=texture2D(m,u+vec2(cos(t),sin(t)*.7)*r).a;}a=a/20.*.5*smoothstep(rail-2.,rail+14.,y);gl_FragColor=vec4(0.,0.,0.,a);}' }));
    const me = new T.Mesh(geo, new T.ShaderMaterial({ ...base, vertexShader: vs('0.,0.,0.'), fragmentShader: 'varying vec2 u;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);gl_FragColor=vec4(c.rgb*c.a,c.a);}' }));
    sh.frustumCulled = me.frustumCulled = false; sh.renderOrder = 0; me.renderOrder = 1;
    const gr = new T.Group(); gr.add(sh, me);
    return { gr, geo, rest, n, a };
  }
  const ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  function poseArm(A, h, dt) {
    const { e, w, t, box } = A.a, k = 1 - Math.exp(-dt * 24);
    h.p.x = lerp(h.p.x, h.g.x, k); h.p.y = lerp(h.p.y, h.g.y, k);
    let dx = h.p.x - t[0], dy = h.p.y - t[1]; const L = Math.hypot(dx, dy), M = 430;
    if (L > M * .6) { const s = (M * .6 + (M * .4) * (1 - Math.exp(-(L - M * .6) / (M * .4)))) / L; dx *= s; dy *= s; } // soft reach limit
    dx = e[0] < t[0] ? clamp(dx, -165, 190) : clamp(dx, -190, 165); // no crossing over, no impossible twist outwards
    const tx = t[0] + dx, ty = t[1] + dy, ex = e[0] + clamp(dx * .1, -16, 16), ey = e[1] + clamp(dy * .1, -8, 14);
    const s = clamp(1 + dy / 900, .9, 1.3);
    let an = Math.atan2(ty - ey, tx - ex) - Math.atan2(t[1] - e[1], t[0] - e[0]); if (an > Math.PI) an -= 2 * Math.PI; if (an < -Math.PI) an += 2 * Math.PI; an = clamp(an * .75, -.95, .95);
    const c = Math.cos(an) * s, sn = Math.sin(an) * s, vx = w[0] - e[0], vy = w[1] - e[1], vv = vx * vx + vy * vy, pos = A.geo.attributes.position.array, vl = Math.sqrt(vv);
    const wx = tx + (w[0] - t[0]) * c - (w[1] - t[1]) * sn, wy = ty + (w[0] - t[0]) * sn + (w[1] - t[1]) * c, fx = wx - ex, fy = wy - ey, fl = Math.hypot(fx, fy) || 1;
    for (let i = 0; i < A.n; i++) {
      const x = A.rest[i * 2], y = A.rest[i * 2 + 1], q = ((x - e[0]) * vx + (y - e[1]) * vy) / vv; let o = ((x - e[0]) * -vy + (y - e[1]) * vx) / vl;
      const up = ss((y - 618) / Math.max(1, e[1] - 618)), ux = x + (ex - e[0]) * up, uy = y + (ey - e[1]) * up;
      const X = x - t[0], Y = y - t[1], hx = tx + X * c - Y * sn, hy = ty + X * sn + Y * c; 
      // three rigid parts (upper arm, forearm, hand) blended at the joints: the sleeve keeps its width
      const th = 1 - .42 * Math.min(1, Math.abs(Math.atan2(fy, fx) - Math.atan2(vy, vx)) / 1.1) * clamp(q * 1.5, 0, 1); o *= th;
      const mx = ex + fx * q - fy / fl * o, my = ey + fy * q + fx / fl * o, a1 = ss((q - .05) / .7), a2 = ss((q - .7) / .5);
      const bx = lerp(ux, mx, a1), by = lerp(uy, my, a1);
      pos[i * 3] = lerp(bx, hx, a2); pos[i * 3 + 1] = lerp(by, hy, a2);
    }
    A.geo.attributes.position.needsUpdate = true;
  }

  // ================================================================ rendering
  let cur = null, idx = -1, pw = 0, t0 = performance.now(), T0 = t0, talkUntil = 0, blinkAt = 1.5, gx = 0, gy = 0, odd = 0;
  const cache = {};
  const load = i => (cache[i] = cache[i] || (async () => { const d = DEALERS[i], [plate, l, r] = await Promise.all([tex(d.file + '_plate.webp'), tex(`${d.file}_arm${d.L.img}.webp`), tex(`${d.file}_arm${d.R.img}.webp`)]); return { d, plate, L: makeArm(l, d.L, d.rail), R: makeArm(r, d.R, d.rail) }; })());
  function resize() {
    const r = stage.getBoundingClientRect(), w = Math.round(clamp(r.width * Math.min(devicePixelRatio, 2), 640, 2560)), h = Math.round(w * H / W);
    if (w === pw) return; pw = w; R.setPixelRatio(1); R.setSize(w, h, false); back.width = w; back.height = h;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || !cur) return;
    const dt = Math.min(.1, (now - t0) / 1000), t = (now - T0) / 1000; t0 = now;
    const talk = now < talkUntil ? 1 : 0, c = cur.d;
    const act = ['L', 'R'].map(s => ({ x: hands[s].g.x - c[s].t[0], y: hands[s].g.y - c[s].t[1] })).sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y))[0];
    gx = lerp(gx, clamp(act.x / 40, -7, 7) + Math.sin(t * .6) * 1.6, 1 - Math.exp(-dt * 4)); gy = lerp(gy, clamp(act.y / 45, -1, 5) + Math.sin(t * .43) * .9 + talk * Math.sin(t * 5) * .7, 1 - Math.exp(-dt * 4));
    const b = t - blinkAt; let k = 0; if (b > 0) { k = b < .08 ? b / .08 : 1 - (b - .08) / .13; if (b > .21) { k = 0; blinkAt = t + 2 + Math.random() * 3.5; } }
    u.blink.value = clamp(k, 0, 1); u.br.value = Math.sin(t * 1.45) * 2.2; u.sway.value.set(gx, gy);
    u.jaw.value = lerp(u.jaw.value, talk * (1.5 + 3 * Math.max(0, Math.sin(t * 15) * .6 + Math.sin(t * 9.7) * .5)), 1 - Math.exp(-dt * 22));
    if (odd++ % 2 === 0) { R.setClearColor(0, 1); R.clear(); R.render(ps, ortho); R.clearDepth(); R.render(bs, cam); back.getContext('2d').drawImage(front, 0, 0); R.setClearColor(0, 0); }
    for (const s of ['L', 'R']) poseArm(cur[s], hands[s], dt);
    R.clear(); R.render(fs, ortho);
  }
  const api = {
    project, setShoe, setDiscard, resize, rest: { L: {}, R: {} },
    hand(s, x, y) { hands[s].g = toPhoto(project(x, y)); hands[s].at = { x, y }; },
    handAt: s => ({ ...hands[s].at }),
    talk(ms) { talkUntil = performance.now() + ms; },
    async dealer(i) {
      const d = await load(i); if (cur) fs.remove(cur.L.gr, cur.R.gr);
      cur = d; idx = i; fs.add(d.L.gr, d.R.gr); u.m.value = d.plate; u.eyes.value.set(...d.d.eyes); u.mouth.value.set(...d.d.mouth); u.body.value.set(...d.d.body); u.rail.value = d.d.rail;
      for (const s of ['L', 'R']) { const t = d.d[s].t; Object.assign(api.rest[s], unproject((t[0] + (s === 'L' ? -34 : 34) - OX) * F, (t[1] - 48) * F)); api.hand(s, api.rest[s].x, api.rest[s].y); hands[s].p = { ...hands[s].g }; }
    },
    count: DEALERS.length, get index() { return idx; },
  };
  resize();
  await api.dealer((new URLSearchParams(location.search).get('croupier') | 0) % DEALERS.length);
  addEventListener('resize', resize); new ResizeObserver(resize).observe(stage.parentElement);
  plane.style.transform = planeMatrix; // last: if anything above failed, the flat table stays intact
  stage.classList.add('three'); document.getElementById('app').classList.add('photo');
  requestAnimationFrame(frame);
  return api;
}
