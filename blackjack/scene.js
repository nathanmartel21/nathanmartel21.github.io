/* 3D dealer + room. The 2D game (cards, chips, seats) keeps its 1280x760 plane
 * coordinates; that plane is projected on the 3D table with the camera's own matrix.
 * Layers: #sceneBack (room, table, shoe: redrawn on change) < #plane (DOM) < #sceneFront (dealer). */
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const W = 1280, H = 760, K = 0.00142;           // metres per plane unit
const P = (x, y, h = 0) => new T.Vector3((x - 640) * K, h, (y - 150) * K);
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = T.MathUtils.clamp, lerp = T.MathUtils.lerp;
const asset = f => new URL('assets/' + f, import.meta.url).href;

const MODELS = [
  { file: 'Male_03', hair: true }, { file: 'Female_04', hair: true },
  { file: 'Male_06', hair: false }, { file: 'Female_01', hair: true },
];

export async function init({ stage, plane }) {
  const front = document.getElementById('sceneFront'), back = document.getElementById('sceneBack');
  const R = new T.WebGLRenderer({ canvas: front, alpha: true, antialias: true });
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 0.95;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  R.autoClear = false; R.setClearColor(0, 0);

  const cam = new T.PerspectiveCamera(36, W / H, 0.1, 60);
  cam.position.set(0, 1.08, 1.98); cam.lookAt(0, 0.1, 0.14); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const VP = new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  function project(x, y, h = 0) { const v = P(x, y, h).project(cam); return { x: (v.x * .5 + .5) * W, y: (-v.y * .5 + .5) * H }; }

  // ---- CSS plane -> screen homography, identical to the camera's projection
  {
    const toWorld = new T.Matrix4().set(K, 0, 0, -640 * K, 0, 0, 0, 0, 0, K, 0, -150 * K, 0, 0, 0, 1);
    const view = new T.Matrix4().set(W / 2, 0, 0, W / 2, 0, -H / 2, 0, H / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    const e = view.multiply(VP).multiply(toWorld).elements, s = 1 / e[15];
    const c = (i, j) => e[i * 4 + j] * s;
    plane.style.transform = `matrix3d(${[c(0, 0), c(0, 1), 0, c(0, 3), c(1, 0), c(1, 1), 0, c(1, 3), 0, 0, 1, 0, c(3, 0), c(3, 1), 0, c(3, 3)].map(v => v.toFixed(9)).join(',')})`;
  }

  const tl = new T.TextureLoader();
  const tex = (f, srgb) => tl.loadAsync(asset(f)).then(t => { t.flipY = true; t.wrapS = t.wrapT = T.RepeatWrapping; if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; });
  const [hdr, room] = await Promise.all([new HDRLoader().loadAsync(asset('room.hdr')), tex('room.jpg', true)]);
  const pm = new T.PMREMGenerator(R);
  hdr.mapping = T.EquirectangularReflectionMapping;
  const env = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose();

  // ================================================================ back scene
  const bs = new T.Scene(); bs.environment = env; bs.environmentIntensity = 0.45;
  const fs = new T.Scene(); fs.environment = env; fs.environmentIntensity = 0.75;
  function lights(scene, shadow) {
    const key = new T.SpotLight(0xfff3e4, 22, 0, 0.62, 0.7, 2); key.position.set(0.75, 2.5, 1.5); key.target.position.set(0, 0.1, 0.05);
    if (shadow) { key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.006; key.shadow.radius = 5; key.shadow.camera.near = .8; key.shadow.camera.far = 5; }
    const rim = new T.SpotLight(0xffe2c0, 4, 0, 0.6, 0.8, 2); rim.position.set(-1.1, 1.7, -1.3); rim.target.position.set(0, .4, -.15);
    const fill = new T.DirectionalLight(0xe8efff, .9); fill.position.set(-1.2, 1.1, 2); scene.add(fill);
    scene.add(key, key.target, rim, rim.target); return key;
  }
  lights(bs, true); lights(fs, true);

  // photographed room, seen from inside a sphere, softened like a camera focused on the dealer
  room.generateMipmaps = true;
  const roomMesh = new T.Mesh(new T.SphereGeometry(14, 64, 40), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, toneMapped: false, uniforms: { m: { value: room } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 u;uniform sampler2D m;void main(){vec3 a=vec3(0.);float n=0.;
      for(int i=0;i<48;i++){float r=sqrt((float(i)+.5)/48.)*.0022,t=float(i)*2.399963;vec3 c=textureLod(m,u+vec2(cos(t)*r,sin(t)*r*2.),1.).rgb;float w=1.+dot(c,c)*2.;a+=c*w;n+=w;}
      a/=n;a*=vec3(.6,.54,.47);gl_FragColor=vec4(a,1.);
      #include <colorspace_fragment>
    }`,
  }));
  roomMesh.scale.x = -1; roomMesh.position.set(0, .9, 0); roomMesh.rotation.y = -1.45; roomMesh.renderOrder = -1;
  const tilt = new T.Group(); tilt.rotation.x = -.34; tilt.add(roomMesh); bs.add(tilt);

  // ---- table
  const canvasTex = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.colorSpace = T.SRGBColorSpace; return t; };
  const noise = (r, g, b, a) => (c, w, h) => { const d = c.createImageData(w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - .5) * a; d.data[i] = r + n; d.data[i + 1] = g + n; d.data[i + 2] = b + n; d.data[i + 3] = 255; } c.putImageData(d, 0, 0); };
  const feltT = canvasTex(256, 256, noise(14, 74, 50, 22)); feltT.repeat.set(5, 5);
  const woodT = canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#4a2413'; c.fillRect(0, 0, w, h); for (let i = 0; i < 160; i++) { c.strokeStyle = `rgba(${Math.random() < .5 ? '20,8,3' : '130,72,36'},${Math.random() * .22})`; c.beginPath(); const y = Math.random() * h; c.moveTo(0, y); c.bezierCurveTo(w * .3, y + 6, w * .6, y - 6, w, y); c.stroke(); } });
  woodT.repeat.set(3, 1);
  const outline = (rx, ry, n = 80) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * Math.PI; return P(640 + rx * Math.cos(t), 150 + ry * Math.sin(t)); });
  const deck = (rx, ry) => { const pts = outline(rx, ry), s = new T.Shape(pts.map(p => new T.Vector2(p.x, -p.z))); return new T.ShapeGeometry(s).rotateX(-Math.PI / 2); };
  const felt = new T.Mesh(deck(604, 566), new T.MeshPhysicalMaterial({ map: feltT, roughness: 1, sheen: .35, sheenColor: new T.Color(0x3f9068), sheenRoughness: .6, envMapIntensity: .5 }));
  felt.position.y = -.001; felt.receiveShadow = true; bs.add(felt);
  const tube = (rx, ry, r, y, mat) => { const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(outline(rx, ry).map(p => p.setY(y))), 140, r, 14), mat); m.castShadow = m.receiveShadow = true; return m; };
  const wood = new T.MeshPhysicalMaterial({ map: woodT, roughness: .4, clearcoat: .6, clearcoatRoughness: .25 });
  const brass = new T.MeshStandardMaterial({ color: 0xc9a050, metalness: 1, roughness: .3 });
  const leather = new T.MeshPhysicalMaterial({ color: 0x1d120d, roughness: .5, clearcoat: .2, clearcoatRoughness: .5 });
  bs.add(tube(622, 584, .03, .002, leather), tube(603, 565, .004, .004, brass));
  const edge = new T.Mesh(new RoundedBoxGeometry(1252 * K, .035, .03, 4, .01), wood); edge.position.set(0, -.008, -.012); bs.add(edge);
  // apron under the rail
  const apr = new T.CylinderGeometry(1, .9, .5, 80, 1, true, -Math.PI / 2, Math.PI); const apron = new T.Mesh(apr, wood); apron.scale.set(628 * K, 1, 590 * K); apron.position.y = -.26; bs.add(apron);

  // ---- shoe (clear acrylic), discard holder, chip tray
  const acrylic = new T.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .16, roughness: .05, clearcoat: 1, side: T.DoubleSide, depthWrite: false });
  const black = new T.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: .3, clearcoat: .6 });
  const paper = canvasTex(256, 8, (c, w, h) => { for (let i = 0; i < w; i++) { c.fillStyle = i % 2 ? '#f4efe4' : '#a9a193'; c.fillRect(i, 0, 1, h); } });
  const cardEdge = new T.MeshStandardMaterial({ map: paper, roughness: .8 });
  const box = (w, h, d, m, r = 0) => { const b = new T.Mesh(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), m); b.castShadow = !m.transparent; b.receiveShadow = true; return b; };
  const shoe = new T.Group(); shoe.position.copy(P(1090, 212)); shoe.rotation.y = .24; bs.add(shoe);
  const L = .25, ww = .105;
  const slope = new T.Group(); slope.rotation.z = .22; slope.position.y = .012; shoe.add(slope);
  for (const z of [-ww / 2, ww / 2]) { const s = box(L, .105, .004, acrylic); s.position.set(L / 2, .052, z); slope.add(s); }
  const floor = box(L, .004, ww, black); floor.position.set(L / 2, 0, 0); slope.add(floor);
  const mouth = box(.014, .1, ww, black, .004); mouth.position.set(0, .05, 0); slope.add(mouth);
  const lip = box(.05, .006, ww, black, .002); lip.position.set(-.02, .004, 0); shoe.add(lip);
  const rear = box(.01, .07, ww, black); rear.position.set(L * .96, .03, 0); shoe.add(rear);
  const stack = box(1, .088, ww * .82, [0, 1, 2, 3, 4, 5].map(() => cardEdge)); stack.position.y = .05; slope.add(stack);
  const cutM = box(.004, .094, ww * .84, new T.MeshStandardMaterial({ color: 0xf2c400 })); cutM.position.y = .05; slope.add(cutM);
  const disc = new T.Group(); disc.position.copy(P(140, 206)); disc.rotation.y = -.17; bs.add(disc);
  const base = box(.15, .006, .115, black, .002); disc.add(base);
  for (const x of [-.073, .073]) { const s = box(.004, .11, .115, acrylic); s.position.set(x, .055, 0); disc.add(s); }
  { const s = box(.15, .11, .004, acrylic); s.position.set(0, .055, -.056); disc.add(s); }
  const dStack = box(.125, 1, .09, [0, 1, 2, 3, 4, 5].map(i => i === 2 ? new T.MeshStandardMaterial({ color: 0x8e1422, roughness: .5 }) : new T.MeshStandardMaterial({ color: 0xe9e2d2, roughness: .8 }))); disc.add(dStack);
  const tray = new T.Group(); tray.position.copy(P(640, 186)); bs.add(tray);
  const tb = box(.44, .012, .085, black, .004); tb.position.y = .004; tray.add(tb);
  ['#e08a00', '#6a2bb0', '#1b1b1b', '#1b1b1b', '#167a3e', '#167a3e', '#c3121f', '#c3121f', '#f2f2f2'].forEach((c, i) => {
    const ct = canvasTex(8, 128, (g, w, h) => { for (let k = 0; k < h; k += 8) { g.fillStyle = c; g.fillRect(0, k, w, 7); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, k + 7, w, 1); } });
    const m = new T.Mesh(new T.CylinderGeometry(.02, .02, .075, 24), new T.MeshStandardMaterial({ map: ct, roughness: .45 }));
    m.rotation.x = Math.PI / 2; m.position.set((i - 4) * .046, .016, 0); m.castShadow = true; tray.add(m);
  });

  let dirty = true;
  const last = {};
  function setShoe(frac, cut) { if (last.s === frac && last.c === cut) return; last.s = frac; last.c = cut; const l = Math.max(.001, L * .86 * frac); stack.scale.x = l; stack.position.x = .01 + l / 2; stack.visible = frac > .003; cutM.visible = cut != null; cutM.position.x = .01 + L * .86 * (cut ?? 0); dirty = true; }
  function setDiscard(frac) { if (last.d === frac) return; last.d = frac; const h = Math.max(.001, .095 * frac); dStack.scale.y = h; dStack.position.y = .003 + h / 2; dStack.visible = frac > .002; dirty = true; }
  setShoe(0, null); setDiscard(0);

  // ================================================================ front scene: dealer
  const occl = new T.MeshBasicMaterial({ colorWrite: false });
  { // the table hides the dealer's legs
    const o = new T.Mesh(deck(626, 588), occl); o.position.y = -.004; o.renderOrder = -2; fs.add(o);
    const e = new T.Mesh(edge.geometry, occl); e.position.copy(edge.position); e.renderOrder = -2; fs.add(e);
    const a = new T.Mesh(apr, occl); a.scale.copy(apron.scale); a.position.copy(apron.position); a.renderOrder = -2; fs.add(a);
    const sh = new T.Mesh(deck(602, 564), new T.ShadowMaterial({ opacity: .5 })); sh.receiveShadow = true; sh.position.y = .001; fs.add(sh);
  }
  const cache = {};
  async function loadModel(i) {
    const M = MODELS[i % MODELS.length], f = M.file;
    if (cache[f]) return cache[f];
    const [g, hc, hn, bc, bn, op] = await Promise.all([new GLTFLoader().loadAsync(asset(f + '.glb')), tex(f + '_head_color.webp', true), tex(f + '_head_normal.webp'),
      tex(f + '_body_color.webp', true), tex(f + '_body_normal.webp'), M.hair ? tex(f + '_opacity.webp', true) : null]);
    // GLTFExporter keeps FBX uv orientation, so flipY stays on
    const mats = {
      head: new T.MeshPhysicalMaterial({ map: hc, normalMap: hn, roughness: .56, specularIntensity: .55, envMapIntensity: 1.2 }),
      body: new T.MeshStandardMaterial({ map: bc, normalMap: bn, roughness: .78 }),
      opacity: new T.MeshStandardMaterial({ map: op, alphaTest: .35, alphaToCoverage: true, side: T.DoubleSide, roughness: .6 }),
    };
    const root = new T.Group(); root.add(g.scene); g.scene.scale.setScalar(.01);
    const bones = {}, meshes = [];
    g.scene.traverse(o => {
      if (o.isBone) bones[o.name.replace(/^Bip01_?/, '') || 'root'] = o;
      if (o.isSkinnedMesh) { const n = o.material.name.replace(/.*_/, ''); o.material = mats[n] || mats.body; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = n !== 'opacity'; meshes.push(o); }
    });
    const bind = new Map(Object.values(bones).map(b => [b, b.quaternion.clone()]));
    root.position.set(0, -1.15, -.22);
    return cache[f] = { root, bones, meshes, bind };
  }
  function morph(d, re, v) { d.meshes.forEach(m => { const k = m.morphTargetDictionary; if (k) for (const n in k) if (re.test(n)) m.morphTargetInfluences[k[n]] = v; }); }

  // ---- inverse kinematics
  const q1 = new T.Quaternion(), q2 = new T.Quaternion(), q3 = new T.Quaternion();
  const wp = b => b.getWorldPosition(new T.Vector3());
  /** Apply a world-space rotation to a bone. */
  function rotW(b, q) { b.parent.getWorldQuaternion(q2); q3.copy(q2).invert(); b.quaternion.premultiply(q2).premultiply(q).premultiply(q3); b.updateMatrixWorld(true); }
  const axis = (b, v, a) => rotW(b, q1.setFromAxisAngle(v, a));
  function aim(b, child, target) { const o = wp(b), a = wp(child).sub(o).normalize(), c = target.clone().sub(o).normalize(); rotW(b, new T.Quaternion().setFromUnitVectors(a, c)); }
  function basis(f, up) { const x = f.clone().normalize(), z = x.clone().cross(up).normalize(), y = z.clone().cross(x); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z)); }
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);

  const hands = { L: { t: P(560, 258), p: P(560, 258) }, R: { t: P(720, 258), p: P(720, 258) } };
  let cur = null, lean = 0, yaw = 0, talkUntil = 0, blinkAt = 2, gx = 0, gy = 0, smile = 0, smileT = .12;

  function pose(d, t, dt) {
    const B = d.bones;
    d.bind.forEach((q, b) => b.quaternion.copy(q));
    d.root.updateMatrixWorld(true);
    let far = 0, side = 0;
    for (const s of ['L', 'R']) {
      const h = hands[s]; h.p.lerp(h.t, 1 - Math.exp(-dt * 26));
      far = Math.max(far, clamp((h.p.z - .13) * 1.15, 0, .8)); side += h.p.x;
    }
    const a = 1 - Math.exp(-dt * 7);
    lean = lerp(lean, far + .06, a); yaw = lerp(yaw, clamp(side * .42, -.5, .5), a);
    const br = Math.sin(t * 1.5) * .006;
    for (const b of [B.Spine, B.Spine1, B.Spine2]) { axis(b, X, lean / 3 + br); axis(b, Y, yaw / 3); axis(b, Z, -yaw * .12); }
    // head: follows the working hand, otherwise faces the players
    const act = hands.L.p.distanceTo(restPos('L')) > hands.R.p.distanceTo(restPos('R')) ? hands.L.p : hands.R.p;
    const busy = act.distanceTo(restPos(act === hands.L.p ? 'L' : 'R')) > .08;
    gx = lerp(gx, busy ? clamp(act.x * .7, -.55, .55) : Math.sin(t * .37) * .07 + Math.sin(t * .9) * .03, 1 - Math.exp(-dt * 5));
    gy = lerp(gy, busy ? .3 : .08 + Math.sin(t * .6) * .015, 1 - Math.exp(-dt * 5));
    axis(B.Neck, X, -lean * .45 + gy * .35); axis(B.Head, X, -lean * .45 + gy * .65);
    axis(B.Neck, Y, (gx - yaw) * .4); axis(B.Head, Y, (gx - yaw) * .6); axis(B.Head, Z, yaw * .2 + Math.sin(t * .5) * .012);
    // legs are hidden: no need to pose them
    for (const s of ['L', 'R']) arm(d, s);
    // face
    const bl = t - blinkAt; let bk = 0; if (bl > 0) { bk = bl < .07 ? bl / .07 : 1 - (bl - .07) / .12; if (bl > .19) { blinkAt = t + 1.8 + Math.random() * 3.5; bk = 0; } }
    const tk = performance.now() < talkUntil ? 1 : 0;
    const m1 = tk * Math.max(0, Math.sin(t * 17) * .5 + Math.sin(t * 11.3) * .4) * .55, m2 = tk * Math.max(0, Math.sin(t * 8.1 + 1)) * .35;
    smile = lerp(smile, tk ? .22 : smileT, a);
    morph(d, /Blink/, clamp(bk, 0, 1)); morph(d, /VI_10/, m1); morph(d, /VI_13/, m2); morph(d, /LipCorner/, smile);
  }
  function restPos(s) { return s === 'L' ? P(560, 258) : P(720, 258); }
  function arm(d, s) {
    const B = d.bones, n = s === 'L' ? 'R' : 'L', sg = s === 'L' ? -1 : 1; // screen left = the dealer's right arm
    const up = B[n + '_UpperArm'], fo = B[n + '_Forearm'], ha = B[n + '_Hand'], f2 = B[n + '_Finger2'];
    const tip = hands[s].p, sh0 = wp(up);
    const dir = V(tip.x - sh0.x * 1.1, 0, Math.max(.12, tip.z - sh0.z)).normalize();
    const pitch = .34;
    const wrist = tip.clone().addScaledVector(dir, -.155); wrist.y += .02 + .155 * Math.tan(pitch);
    // clavicle helps far reaches
    const reach0 = wrist.distanceTo(sh0); axis(B[n + '_Clavicle'], Y, sg * -clamp((reach0 - .45) * .9, 0, .35));
    const S = wp(up), l1 = wp(fo).distanceTo(S), l2 = wp(ha).distanceTo(wp(fo));
    const v = wrist.clone().sub(S); let D = v.length(); const u = v.clone().divideScalar(D);
    if (D > (l1 + l2) * .985) { D = (l1 + l2) * .985; wrist.copy(S).addScaledVector(u, D); wrist.y = Math.max(wrist.y, .06); }
    D = Math.max(D, Math.abs(l1 - l2) + .05);
    const ca = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const pole = V(sg * .85, -.45, -.35); pole.addScaledVector(u, -pole.dot(u)).normalize();
    const E = S.clone().addScaledVector(u, l1 * ca).addScaledVector(pole, l1 * sa);
    E.y = Math.max(E.y, .055);
    aim(up, fo, E); aim(fo, ha, wrist);
    // hand: palm down, fingers towards the target
    const f1 = B[n + '_Finger1'], f4 = B[n + '_Finger4'];
    const want = basis(dir.clone().multiplyScalar(Math.cos(pitch)).add(V(0, -Math.sin(pitch), 0)), Y);
    const now = () => { const f = wp(f2).sub(wp(ha)), lat = wp(f1).sub(wp(f4)); return basis(f, (sg > 0 ? f.clone().cross(lat).negate() : f.clone().cross(lat)).multiplyScalar(palmSign)); };
    const fa = wp(ha).sub(wp(fo)).normalize();
    const dq = want.clone().multiply(now().invert());
    // share the twist with the forearm, otherwise the cuff wrings like a sweet wrapper
    let tw = 2 * Math.atan2(V(dq.x, dq.y, dq.z).dot(fa), dq.w); if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
    axis(fo, fa, tw * .55);
    rotW(ha, want.clone().multiply(now().invert()));
    const latW = V(0, 1, 0).cross(dir).normalize();
    for (let k = 1; k <= 4; k++) for (const [j, c] of [['', .02], ['1', .17], ['2', .14]]) axis(B[`${n}_Finger${k}${j}`], latW, c + k * .015);
  }
  const palmSign = 1;

  // ================================================================ rendering
  let pw = 0;
  function resize() {
    const r = stage.getBoundingClientRect(), w = Math.round(clamp(r.width * Math.min(devicePixelRatio, 2), 640, 2560)), h = Math.round(w * H / W);
    if (w === pw) return; pw = w; R.setPixelRatio(1); R.setSize(w, h, false); back.width = w; back.height = h; dirty = true;
  }
  function drawBack() {
    dirty = false; R.setClearColor(0, 1); R.clear(); R.render(bs, cam);
    back.getContext('2d').drawImage(front, 0, 0); R.setClearColor(0, 0);
  }
  let t0 = performance.now(), T0 = t0, fails = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(.1, (now - t0) / 1000); t0 = now;
    if (dirty) drawBack();
    R.clear();
    if (filmOn) filmFrame(now, dt); else if (cur) pose(cur, (now - T0) / 1000, dt);
    R.render(fs, cam);
  }

  // ================================================================ filmed dealer (optional local clip)
  // assets/local/dealer.webm: colour on the left half, matte on the right half.
  const SEG = { idle: [8.45, 9.2, .4], talk: [9.9, 12.6, 1], deal: [3.05, 6.3, 1.25], pay: [13, 15.6, 1] };
  let film = null, filmOn = false;
  async function loadFilm() {
    if (film) return film;
    const url = URL.createObjectURL(await (await fetch(asset('local/dealer.webm'))).blob()); // blob: seekable on any server
    const mk = () => new Promise((ok, ko) => { const v = document.createElement('video'); v.muted = v.playsInline = true; v.preload = 'auto'; v.src = url; v.oncanplaythrough = () => ok(v); v.onerror = () => ko(new Error('pas de croupier filmé')); });
    const vs = await Promise.all([mk(), mk()]);
    const tx = vs.map(v => { const t = new T.VideoTexture(v); t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; return t; });
    const size = .8, mat = new T.ShaderMaterial({ transparent: true, premultipliedAlpha: true, toneMapped: false, depthWrite: false,
      uniforms: { a: { value: tx[0] }, b: { value: tx[1] }, k: { value: 0 } },
      vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 u;uniform sampler2D a,b;uniform float k;
        vec4 g(sampler2D t){vec3 c=texture2D(t,vec2(u.x*.498+.001,u.y)).rgb;float m=smoothstep(.12,.92,texture2D(t,vec2(.501+u.x*.498,u.y)).r);c.g=min(c.g,max(c.r,c.b)*1.04);return vec4(pow(c,vec3(.88))*vec3(1.06,1.,.93)*m,m);}
        void main(){gl_FragColor=mix(g(a),g(b),k);}` });
    const mesh = new T.Mesh(new T.PlaneGeometry(size, size), mat);
    mesh.position.set(0, size / 2 - .035, -.1); mesh.lookAt(cam.position.x, mesh.position.y + .12, cam.position.z);
    return film = { vs, mat, mesh, cur: 0, seg: null, fade: 1, busyUntil: 0, want: 'idle' };
  }
  function play(name) {
    const f = film, [s, , r] = SEG[name], n = 1 - f.cur, v = f.vs[n];
    if (f.pending) return; f.pending = true;
    v.currentTime = s; v.playbackRate = r;
    const go = () => { v.removeEventListener('seeked', go); v.play().catch(() => {}); f.cur = n; f.seg = name; f.fade = 0; f.pending = false; };
    v.addEventListener('seeked', go);
  }
  function filmFrame(now, dt) {
    const f = film, v = f.vs[f.cur];
    const moving = ['L', 'R'].some(s => hands[s].t.distanceTo(restPos(s)) > .06);
    const want = moving ? (S0.pay ? 'pay' : 'deal') : now < talkUntil ? 'talk' : 'idle';
    f.fade = Math.min(1, f.fade + dt / .13);
    f.mat.uniforms.k.value = f.cur === 1 ? f.fade : 1 - f.fade;
    if (f.fade >= 1) { f.vs[1 - f.cur].pause();
      const hold = now - (f.since || 0) < 700;
      if (!f.seg || v.currentTime >= SEG[f.seg][1] - .15 * SEG[f.seg][2] || (want !== f.seg && !hold)) { if (!f.pending) f.since = now; play(want); } }
  }
  const S0 = { pay: false };
  let idx = -1;
  const api = {
    project, setShoe, setDiscard, resize,
    hand(s, x, y) { hands[s].t.copy(P(x, y)); S0.pay = s === 'L'; },
    handAt(s) { const p = hands[s].t; return { x: p.x / K + 640, y: p.z / K + 150 }; },
    rest: { L: { x: 560, y: 258 }, R: { x: 720, y: 258 } },
    talk(ms) { talkUntil = performance.now() + ms; },
    async dealer(i) {
      if (i === MODELS.length) { const f = await loadFilm(); if (cur) fs.remove(cur.root); cur = null; fs.add(f.mesh); filmOn = true; idx = i; return; }
      const d = await loadModel(i); if (filmOn) { fs.remove(film.mesh); film.vs.forEach(v => v.pause()); filmOn = false; } if (cur) fs.remove(cur.root); cur = d; idx = i; fs.add(d.root); blinkAt = (performance.now() - T0) / 1000 + 1; },
    get count() { return MODELS.length + (hasFilm ? 1 : 0); }, get index() { return idx; },
  };
  front.addEventListener('webglcontextrestored', () => { dirty = true; });
  resize();
  const pick = new URLSearchParams(location.search).get('croupier');
  let hasFilm = false;
  if (pick === null || +pick === MODELS.length) { try { const r = await fetch(asset('local/dealer.webm'), { method: 'HEAD' }); hasFilm = r.ok; if (hasFilm) await api.dealer(MODELS.length); } catch { hasFilm = false; } }
  if (!filmOn) await api.dealer((pick | 0) % MODELS.length);
  addEventListener('resize', resize); new ResizeObserver(resize).observe(stage.parentElement);
  stage.classList.add('three');
  requestAnimationFrame(frame);
  return api;
}
