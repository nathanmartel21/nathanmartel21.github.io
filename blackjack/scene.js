/* Photographic dealer. A generated photograph (the person does not exist) is the table. Arms: either AI-generated
 * pose photographs bent by a skeleton (posearm.js), or 3D limbs rebuilt from the photo (assets/rig.json).
 * Layers: #sceneBack (photo, shoe) < #plane (DOM chips) < #sceneFront (3D cards, arms, shadows) < #planeTop (totals). */
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCards } from './cards3d.js?v=1';
import { makePoseArm, drawPoseArm } from './posearm.js?v=1';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const W = 1280, H = 760, K = 0.00142;           // metres per plane unit
const PW = 2048, PH = 1152, F = H / PH, OX = (PW - W / F) / 2; // photo pixels, cover-fitted on the stage
const P = (x, y, h = 0) => new T.Vector3((x - 640) * K, h, (y - 150) * K);
const clamp = T.MathUtils.clamp, lerp = T.MathUtils.lerp;
const asset = f => new URL('assets/' + f + '?v=6', import.meta.url).href;
const toPhoto = p => ({ x: p.x / F + OX, y: p.y / F });

const DEALERS = [
  { file: 'woman', eyes: [1006, 186, 1080, 184], mouth: [1045, 264], body: [1047, 420], rail: 768 },
  { file: 'man', eyes: [920, 166, 990, 165], mouth: [956, 249], body: [955, 430], rail: 768 },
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
  const u = { m: { value: null }, eyes: { value: new T.Vector4() }, mouth: { value: new T.Vector2() }, body: { value: new T.Vector2() }, rail: { value: 768 }, blink: { value: 0 }, jaw: { value: 0 }, br: { value: 0 }, sway: { value: new T.Vector2() }, lean: { value: new T.Vector2() } };
  const photo = new T.Mesh(new T.PlaneGeometry(PW, PH), new T.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: T.DoubleSide,
    vertexShader: 'varying vec2 p;void main(){p=vec2(position.x+1024.,position.y+576.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 p;uniform sampler2D m;uniform vec4 eyes;uniform vec2 mouth,body,sway,lean;uniform float rail,blink,jaw,br;
      float g(vec2 d,vec2 r){d/=r;return exp(-dot(d,d));}
      vec3 at(vec2 q){return texture2D(m,vec2(q.x/2048.,1.-q.y/1152.)).rgb;}
      vec2 lid(vec2 q,vec2 e){vec2 d=q-e;float w=1.-smoothstep(.55,1.,abs(d.x)/25.);float top=-15.,bot=8.;
        if(d.y>top&&d.y<bot){float edge=mix(-8.,6.,blink);float s=d.y<edge?mix(top,-8.,(d.y-top)/(edge-top)):d.y;q.y=mix(q.y,e.y+s,w*step(.01,blink));}return q;}
      void main(){vec2 q=p;
        float head=g(q-vec2(mouth.x,mouth.y-60.),vec2(120.,170.));
        q-=lean*smoothstep(rail-60.,rail-330.,q.y)*(1.-smoothstep(210.,470.,abs(q.x-body.x)))*smoothstep(-120.,90.,q.y)*(1.+.35*smoothstep(body.y-40.,mouth.y,q.y)); q-=sway*head; float keep=smoothstep(rail-70.,rail-130.,q.y);
        q.y+=br*g(q-body,vec2(190.,150.))*keep;
        q=lid(q,eyes.xy);q=lid(q,eyes.zw);
        vec2 d=q-mouth; float below=smoothstep(-2.,10.,d.y); q.y-=jaw*below*g(d-vec2(0.,16.),vec2(46.,34.));
        vec3 c=at(q);
        float open=jaw*.16*g(d-vec2(0.,1.+jaw*.4),vec2(17.,.8+jaw*.55)); c=mix(c,vec3(.17,.05,.05),clamp(open,0.,.85));
        gl_FragColor=vec4(c,1.);}`,
  }));
  photo.position.set(PW / 2, PH / 2, 0);
  const ps = new T.Scene(); ps.add(photo);

  // ================================================================ arms: 3D limbs wearing the photo
  const fs = new T.Scene(), shadowScene = new T.Scene(), V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), UP = V(0, 1, 0);
  const ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const hands = {}; for (const s of ['L', 'R']) hands[s] = { p: V(), g: V(), lift: 0, carry: false, yaw: 0, sp: 0, curl: 0, at: { x: 0, y: 0 } };
  const lean = V();
  function grid(nx, ny, pos, uv) {
    const idx = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i; idx.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); return g;
  }
  const VS = 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
  const shadowMat = new T.ShaderMaterial({ side: T.DoubleSide, depthTest: false, depthWrite: false, blending: T.NoBlending,
    vertexShader: 'varying vec2 u;varying float h;void main(){u=uv;h=max(position.y,0.);vec3 p=position;p.x+=h*.12;p.z+=h*.22;p.y=0.;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
    fragmentShader: 'varying vec2 u;varying float h;uniform sampler2D m;void main(){if(texture2D(m,u).a<.4)discard;gl_FragColor=vec4(0.,0.,0.,mix(1.,.15,clamp(h/.3,0.,1.)));}', uniforms: { m: { value: null } } });
  function makeArm(r, sleeveTex, handTex) {
    const [NR, NT, GX, GY] = rig.n, v3 = a => V(a[0], a[1], a[2]), px = (b, x, y) => [(x - b[0]) / (b[2] - b[0]), 1 - (y - b[1]) / (b[3] - b[1])];
    const uv = []; for (let k = 0; k < r.uv.length; k += 2) uv.push(...px(r.box, r.uv[k], r.uv[k + 1]));
    const sg = grid(NT, NR - 1, r.pos, uv), huv = []; for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) huv.push(i / GX, 1 - j / GY);
    const hg = grid(GX, GY, r.hand, huv);
    sg.setAttribute('v', new T.BufferAttribute(Float32Array.from({ length: NR * (NT + 1) }, (_, k) => (k / (NT + 1) | 0) / (NR - 1)), 1));
    sg.setAttribute('f', new T.BufferAttribute(Float32Array.from({ length: NR * (NT + 1) }, (_, k) => Math.sin(k % (NT + 1) / NT * 2 * Math.PI)), 1));
    const sleeve = new T.Mesh(sg, new T.ShaderMaterial({ uniforms: { m: { value: sleeveTex } }, side: T.DoubleSide, toneMapped: false, vertexShader: 'attribute float v,f;varying float k,s;' + VS.replace('u=uv;', 'u=uv;k=v;s=f;'),
      // the hem of the cuff, its stitching, and the darkness inside it
      fragmentShader: 'varying vec2 u;varying float k,s;uniform sampler2D m;void main(){vec3 c=texture2D(m,u).rgb;c*=mix(vec3(1.),vec3(.66,.65,.68),smoothstep(.5,.72,k)*(1.-smoothstep(-.1,.85,s)));float st=smoothstep(.006,.0,abs(k-.955));c*=1.-.07*st-.16*smoothstep(.985,1.,k);if(gl_FrontFacing)c*=mix(1.,.36,smoothstep(.75,.85,k));gl_FragColor=vec4(c,1.);}' }));
    const hand = new T.Mesh(hg, new T.ShaderMaterial({ uniforms: { m: { value: handTex } }, side: T.DoubleSide, toneMapped: false, transparent: true, premultipliedAlpha: true, depthWrite: false, vertexShader: VS,
      fragmentShader: 'varying vec2 u;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);gl_FragColor=vec4(c.rgb*c.a,c.a);}' }));
    const sh = [[sg, sleeveTex], [hg, handTex]].map(([g, t]) => { const m = new T.Mesh(g, shadowMat.clone()); m.material.uniforms.m.value = t; m.frustumCulled = false; return m; });
    sleeve.frustumCulled = hand.frustumCulled = false; sleeve.renderOrder = 1; hand.renderOrder = 2;
    const A = { sleeve, hand, sh, S: v3(r.S), E: v3(r.E), W: v3(r.W), T: v3(r.T), sr: Float32Array.from(r.pos), hr: Float32Array.from(r.hand), hg: r.hg, ie: r.ie, NR, NT };
    A.se = A.E.clone().sub(A.S); A.ew = A.W.clone().sub(A.E); A.l1 = A.se.length(); A.l2 = A.ew.length(); A.wt = A.T.clone().sub(A.W);
    A.dir = A.W.clone().sub(A.S).normalize(); A.pole = A.se.clone().addScaledVector(A.dir, -A.se.dot(A.dir)).normalize();
    A.axis = V(A.wt.x, 0, A.wt.z).normalize(); A.lh = A.wt.length();
    return A;
  }
  const poseScene = new T.Scene(), poseShade = new T.Scene();
  function useArms(d) { fs.clear(); shadowScene.clear(); poseScene.clear(); poseShade.clear(); if (d.poses) { for (const s of ['L', 'R']) { poseScene.add(...d[s].meshes); poseShade.add(...d[s].shades); } return; } for (const s of ['L', 'R']) { fs.add(d[s].sleeve, d[s].hand); shadowScene.add(...d[s].sh); } }
  const q0 = new T.Quaternion(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), qy = new T.Quaternion(), qp = new T.Quaternion(), q3 = new T.Quaternion();
  const m1 = new T.Matrix4(), m2 = new T.Matrix4(), mh = new T.Matrix4(), a1 = V(), a2 = V(), a3 = V(), a4 = V();
  const rigid = (m, q, from, to) => m.makeRotationFromQuaternion(q).setPosition(a4.copy(from).applyQuaternion(q).negate().add(to));
  const side = V();
  function follow(h, dt) {
    // the hand follows its goal; it rises on its way when it carries nothing
    const k = 1 - Math.exp(-dt * 26), bx = h.p.x, bz = h.p.z; h.p.lerp(h.g, k);
    h.sp = lerp(h.sp, Math.hypot(h.p.x - bx, h.p.z - bz) / Math.max(dt, .004), 1 - Math.exp(-dt * 12));
    h.lift = lerp(h.lift, h.carry ? .006 : Math.min(.05, h.sp * .06), 1 - Math.exp(-dt * 14));
    h.curl = lerp(h.curl, h.carry ? .16 : clamp(h.sp * .25, 0, .3), 1 - Math.exp(-dt * 12));
  }
  function poseArm(A, h, dt, t, sgn) {
    const idle = 1 - clamp(h.sp * 4, 0, 1);
    const tip = a1.set(h.p.x + Math.sin(t * .7 + sgn) * .0015 * idle, A.T.y + h.lift, h.p.z + Math.sin(t * .9 + sgn * 2) * .0012 * idle);
    const S = h.S || (h.S = V()), W = h.W || (h.W = V()), E = h.E || (h.E = V()), D = h.D || (h.D = V());
    tip.x = sgn > 1 ? Math.max(tip.x, A.S.x - .31) : Math.min(tip.x, A.S.x + .31); // no crossing over the other hand
    S.copy(A.S).add(lean);
    const max = (A.l1 + A.l2) * .985; let yaw = h.yaw;
    for (let n = 0; n < 4; n++) {
      qy.setFromAxisAngle(UP, yaw); W.copy(tip).sub(a2.copy(A.wt).applyQuaternion(qy));
      D.copy(W).sub(S); let L = D.length();
      if (L > max) { // out of reach: stay on the felt and stop short, the card slides on alone
        const dy = S.y - W.y, hz = Math.hypot(D.x, D.z), ok = Math.sqrt(Math.max(.001, max * max - dy * dy)); W.x = S.x + D.x / hz * ok; W.z = S.z + D.z / hz * ok; D.copy(W).sub(S); L = D.length();
      }
      const min = Math.abs(A.l1 - A.l2) + .06; if (L < min) { W.z += min - L; D.copy(W).sub(S); L = D.length(); }
      D.normalize(); const c = clamp((A.l1 * A.l1 + L * L - A.l2 * A.l2) / (2 * L), -A.l1, A.l1), r = Math.sqrt(Math.max(0, A.l1 * A.l1 - c * c));
      q0.setFromUnitVectors(A.dir, D); E.copy(S).addScaledVector(D, c).addScaledVector(a2.copy(A.pole).applyQuaternion(q0).lerp(A.pole, .65).addScaledVector(D, -a3.copy(A.pole).applyQuaternion(q0).lerp(A.pole, .65).dot(D)).normalize(), r);
      a2.copy(W).sub(E); let d = Math.atan2(a2.x, a2.z) - Math.atan2(A.ew.x, A.ew.z); d = Math.atan2(Math.sin(d), Math.cos(d));
      yaw = clamp(d * .72, sgn > 1 ? -1 : -.72, sgn > 1 ? .72 : 1) * .6 + yaw * .4;
    }
    h.yaw = lerp(h.yaw, yaw, 1 - Math.exp(-dt * 16)); h.need = Math.max(0, Math.hypot(tip.x - W.x, tip.z - W.z) - A.lh * .98);
    q1.setFromUnitVectors(a2.copy(A.se).normalize(), a3.copy(E).sub(S).normalize()); rigid(m1, q1, A.S, S);
    q2.setFromUnitVectors(a2.copy(A.ew).normalize(), a3.copy(W).sub(E).normalize()); rigid(m2, q2, A.E, E);
    qy.setFromAxisAngle(UP, h.yaw); side.set(A.axis.z, 0, -A.axis.x); qp.setFromAxisAngle(side, clamp(h.lift * 3.2, 0, .2)); q3.copy(qy).multiply(qp);
    // a hand turned sideways also rolls, its back towards the player, instead of vanishing edge-on
    const roll = Math.sin(h.yaw + Math.atan2(A.axis.x, A.axis.z)) - A.axis.x; qp.setFromAxisAngle(A.axis, roll * .62); q3.multiply(qp); rigid(mh, q3, A.W, W); mh.elements[13] += Math.abs(roll) * .012;
    const f = A.sr, o = A.sleeve.geometry.attributes.position.array, e0 = m1.elements, e1 = m2.elements, eh = mh.elements, row = A.NT + 1;
    for (let i = 0; i < f.length; i += 3) {
      const uu = (i / 3 / row | 0) / (A.NR - 1), x = f[i], y = f[i + 1], z = f[i + 2], w0 = 1 - ss(uu / .22), w = ss((uu - A.ie + .14) / .28);
      const ux = e0[0] * x + e0[4] * y + e0[8] * z + e0[12], uy = e0[1] * x + e0[5] * y + e0[9] * z + e0[13], uz = e0[2] * x + e0[6] * y + e0[10] * z + e0[14];
      const fx = e1[0] * x + e1[4] * y + e1[8] * z + e1[12], fy = e1[1] * x + e1[5] * y + e1[9] * z + e1[13], fz = e1[2] * x + e1[6] * y + e1[10] * z + e1[14];
      o[i] = lerp(lerp(ux, fx, w), x + lean.x, w0); o[i + 1] = lerp(lerp(uy, fy, w), y + lean.y, w0); o[i + 2] = lerp(lerp(uz, fz, w), z + lean.z, w0);
    }
    A.sleeve.geometry.attributes.position.needsUpdate = true;
    const r = A.hr, p = A.hand.geometry.attributes.position.array, sn = A.axis;
    for (let i = 0, n = 0; i < r.length; i += 3, n++) {
      const g = A.hg[n]; let x = r[i], y = r[i + 1], z = r[i + 2];
      if (g > .5) { const c = (g - .5) * A.lh, b = h.curl * (g - .5) * 1.6; y += Math.min(h.lift * .6, .02) * (g - .5) - c * Math.sin(b) * .3 + h.curl * .03 * Math.sin(Math.min(1, (g - .5) * 2) * Math.PI); x -= sn.x * c * (1 - Math.cos(b * 2)); z -= sn.z * c * (1 - Math.cos(b * 2)); }
      const w = ss((.13 - g) / .28), hx = eh[0] * x + eh[4] * y + eh[8] * z + eh[12], hy = eh[1] * x + eh[5] * y + eh[9] * z + eh[13], hz = eh[2] * x + eh[6] * y + eh[10] * z + eh[14];
      const fx = e1[0] * x + e1[4] * y + e1[8] * z + e1[12], fy = e1[1] * x + e1[5] * y + e1[9] * z + e1[13], fz = e1[2] * x + e1[6] * y + e1[10] * z + e1[14];
      p[i] = lerp(hx, fx, w); p[i + 1] = lerp(hy, fy, w); p[i + 2] = lerp(hz, fz, w);
    }
    A.hand.geometry.attributes.position.needsUpdate = true;
  }
  const sT = new T.WebGLRenderTarget(384, 228), quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), qs = new T.Scene();
  const blur = new T.ShaderMaterial({ uniforms: { m: { value: sT.texture }, r: { value: 1 } }, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 u;uniform sampler2D m;uniform float r;void main(){if(u.y>.4)discard;float a=0.,b=0.;for(int i=0;i<28;i++){float q=sqrt((float(i)+.5)/28.),t=float(i)*2.4;vec2 d=vec2(cos(t),sin(t)*1.2)*q;a+=texture2D(m,u+d*.006*r).a;b+=texture2D(m,u+d*.026*r).a;}
      float edge=1.-smoothstep(${(1 - 774 / PH).toFixed(4)},${(1 - 766 / PH).toFixed(4)},u.y);gl_FragColor=vec4(0.,0.,0.,(a/28.*.34+b/28.*.36)*mix(.35,1.,edge)*(1.-smoothstep(.385,.40,u.y)));}` });
  qs.add(new T.Mesh(new T.PlaneGeometry(2, 2), blur));
  const cards = createCards({ P, K, layer: document.getElementById('cardLayer') || document.createElement('div'), renderer: R });
  function drawArms(dt, t) {
    // the torso leans towards whatever is hard to reach, shoulders and photo together
    let x = 0, z = 0; for (const s of ['L', 'R']) { const h = hands[s], A = cur[s], dx = h.g.x - A.S.x, dz = h.g.z - A.S.z, d = Math.hypot(dx, dz), rx = api.rest[s], d0 = Math.max(.42, Math.hypot((rx.x - 640) * K - A.S.x, (rx.y - 150) * K - A.S.z) + .02), ex = clamp((d - d0) * .35, 0, .07); x += dx / d * ex; z += dz / d * ex; }
    const lk = cur.poses ? .6 : 1; lean.lerp(a1.multiplyScalar(0).set(lk * clamp(x, -.06, .06), -Math.abs(z) * .12, clamp(z, 0, .06)), 1 - Math.exp(-dt * 7));
    const c = cur.L.S.clone().add(cur.R.S).multiplyScalar(.5), b = c.clone().add(lean).project(cam); c.project(cam); u.lean.value.set((b.x - c.x) * W / 2 / F, -(b.y - c.y) * H / 2 / F);
    for (const s of ['L', 'R']) follow(hands[s], dt);
    if (cur.poses) for (const s of ['L', 'R']) {
      const h = hands[s], g = a1.set(h.p.x, 0, h.p.z).project(cam), q = [(g.x * .5 + .5) * W / F + OX, (-g.y * .5 + .5) * H / F], i = s === 'L' ? 1 : 2, calm = 1 - clamp(h.sp * 4, 0, 1);
      drawPoseArm(cur[s], [q[0] + Math.sin(t * .7 + i) * 1.6 * calm, q[1] + Math.sin(t * .9 + i * 2) * calm], [u.lean.value.x, u.lean.value.y], h.lift * 520, dt);
    } else { poseArm(cur.L, hands.L, dt, t, 1); poseArm(cur.R, hands.R, dt, t, 2); }
    R.setRenderTarget(sT); R.setClearColor(0, 0); 
    const n = cards.sync(dt); R.clear(); if (n) R.render(cards.shadows, cam); R.setRenderTarget(null);
    R.clear(); if (n) { blur.uniforms.r.value = .55; R.render(qs, quadCam); R.render(cards.scene, cam); R.clearDepth(); }
    R.setRenderTarget(sT); R.clear(); if (cur.poses) R.render(poseShade, ortho); else R.render(shadowScene, cam); R.setRenderTarget(null);
    blur.uniforms.r.value = 1; R.render(qs, quadCam); if (cur.poses) R.render(poseScene, ortho); else R.render(fs, cam);
  }

  // ================================================================ rendering
  let cur = null, idx = -1, pw = 0, t0 = performance.now(), T0 = t0, talkUntil = 0, blinkAt = 1.5, gx = 0, gy = 0, odd = 0;
  const cache = {};
  const [rig, poseSet] = await Promise.all(['rig.json', 'poses.json'].map(async f => (await fetch(asset(f))).json()));
  const load = i => (cache[i] = cache[i] || (async () => {
    const d = DEALERS[i], f = d.file, plate = tex(`${f}_plate.webp`);
    if (poseSet[f]) {
      const arm = async s => { const l = poseSet[f].filter(q => q.n[0] === s); return makePoseArm(l, await Promise.all(l.map(q => tex(`${f}_${q.n}.webp`)))); };
      const [pl, L, Rr] = await Promise.all([plate, arm('L'), arm('R')]);
      for (const A of [L, Rr]) { const q = unproject((A.rest.F[0] - OX) * F, A.rest.F[1] * F); A.T = P(q.x, q.y); A.S = V(A === L ? -.175 : .22, .389, -.2); }
      return { d, plate: pl, L, R: Rr, poses: true };
    }
    const t = await Promise.all([plate, ...['sleeveL', 'handL', 'sleeveR', 'handR'].map(n => tex(`${f}_${n}.webp`))]);
    return { d, plate: t[0], L: makeArm(rig[f].L, t[1], t[2]), R: makeArm(rig[f].R, t[3], t[4]) };
  })());
  let quality = 1, slow = 0, n0 = 0; // a slow computer gets a smaller picture instead of a jerky one
  function pace(ms) { n0++; slow = lerp(slow, ms, .05); if (n0 > 60 && slow > 34 && quality > .5) { quality = Math.max(.5, quality * .78); n0 = 0; resize(); } }
  function resize() {
    const r = stage.getBoundingClientRect(), w = Math.round(clamp(r.width * Math.min(devicePixelRatio, 2) * quality, 640, 2560)), h = Math.round(w * H / W);
    if (w === pw) return; pw = w; R.setPixelRatio(1); R.setSize(w, h, false); back.width = w; back.height = h;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || !cur) return;
    const dt = Math.min(.1, (now - t0) / 1000), t = (now - T0) / 1000; t0 = now;
    pace(dt * 1000);
    const talk = now < talkUntil ? 1 : 0;
    const act = ['L', 'R'].map(s => ({ x: hands[s].g.x - cur[s].T.x, z: hands[s].g.z - cur[s].T.z })).sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
    gx = lerp(gx, clamp(act.x * 24, -9, 9) + Math.sin(t * .6) * 1.6, 1 - Math.exp(-dt * 4)); gy = lerp(gy, clamp(act.z * 14, -1, 5) + Math.sin(t * .43) * .9 + talk * Math.sin(t * 5) * .7, 1 - Math.exp(-dt * 4));
    const b = t - blinkAt; let k = 0; if (b > 0) { k = b < .08 ? b / .08 : 1 - (b - .08) / .13; if (b > .21) { k = 0; blinkAt = t + 2 + Math.random() * 3.5; } }
    u.blink.value = clamp(k, 0, 1); u.br.value = Math.sin(t * 1.45) * 2.2; u.sway.value.set(gx, gy);
    u.jaw.value = lerp(u.jaw.value, talk * (1.5 + 3 * Math.max(0, Math.sin(t * 15) * .6 + Math.sin(t * 9.7) * .5)), 1 - Math.exp(-dt * 22));
    if (odd++ % 2 === 0) { R.setClearColor(0, 1); R.clear(); R.render(ps, ortho); R.clearDepth(); R.render(bs, cam); back.getContext('2d').drawImage(front, 0, 0); R.setClearColor(0, 0); }
    drawArms(dt, t);
  }
  const api = {
    project, setShoe, setDiscard, resize, rest: { L: {}, R: {} },
    hand(s, x, y, carry) { hands[s].g.copy(P(x, y)); hands[s].carry = !!carry; hands[s].at = { x, y }; },
    handAt: s => ({ ...hands[s].at }),
    talk(ms) { talkUntil = performance.now() + ms; },
    async dealer(i) {
      const d = await load(i); cur = d; idx = i; u.m.value = d.plate; u.eyes.value.set(...d.d.eyes); u.mouth.value.set(...d.d.mouth); u.body.value.set(...d.d.body); u.rail.value = d.d.rail;
      useArms(d);
      for (const s of ['L', 'R']) { const a = d[s]; const o = d.poses ? 1.9 : 1; Object.assign(api.rest[s], { x: (a.T.x + o * (s === 'L' ? -.02 : .02)) / K + 640, y: (a.T.z - .055 * (d.poses ? .5 : 1)) / K + 150 }); api.hand(s, api.rest[s].x, api.rest[s].y); hands[s].p.copy(hands[s].g); hands[s].lift = 0; }
    },
    count: DEALERS.length, get index() { return idx; },
  };
  resize();
  await api.dealer((new URLSearchParams(location.search).get('croupier') | 0) % DEALERS.length);
  addEventListener('resize', resize); new ResizeObserver(resize).observe(stage.parentElement);
  const top = document.getElementById('planeTop'); if (top) top.style.transform = planeMatrix;
  plane.style.transform = planeMatrix; // last: if anything above failed, the flat table stays intact
  stage.classList.add('three'); document.getElementById('app').classList.add('photo');
  requestAnimationFrame(frame);
  return api;
}
