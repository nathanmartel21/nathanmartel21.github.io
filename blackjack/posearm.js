/* Arms made of AI-generated photographs: the pose nearest to where the hand must go is picked, and its picture is
 * bent by its own skeleton (shoulder, elbow, wrist, fingers) to land exactly there. Photo pixels, y down. */
import * as T from 'three';
const { clamp, lerp } = T.MathUtils, ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, GX = 20, GY = 34;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = a => Math.hypot(a[0], a[1]) || 1e-6, nrm = a => { const l = len(a); return [a[0] / l, a[1] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const VS = 'varying vec2 u;uniform vec2 off;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position.xy+off,0.,1.);}';

export function makePoseArm(list, textures) {
  const poses = list.map((q, n) => {
    const [S, , E, W, F] = q.J, [x0, y0, x1, y1] = q.box, N = (GX + 1) * (GY + 1), rest = new Float32Array(N * 2), w = new Float32Array(N * 3), uv = [], idx = [];
    const bE = nrm([nrm(sub(E, S))[0] + nrm(sub(W, E))[0], nrm(sub(E, S))[1] + nrm(sub(W, E))[1]]), bW = nrm([nrm(sub(W, E))[0] + nrm(sub(F, W))[0], nrm(sub(W, E))[1] + nrm(sub(F, W))[1]]), dS = nrm(sub(E, S));
    for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) {
      const k = j * (GX + 1) + i, p = [lerp(x0, x1, i / GX), lerp(y0, y1, j / GY)]; rest.set(p, k * 2); uv.push(i / GX, 1 - j / GY);
      const a = ss(.5 + dot(sub(p, E), bE) / 130), b = ss(.5 + (dot(sub(p, W), bW) - 4) / 74);
      w[k * 3] = 1 - ss((dot(sub(p, S), dS) + 6) / 90); w[k * 3 + 1] = a; w[k * 3 + 2] = b;
      if (i < GX && j < GY) idx.push(k, k + 1, k + GX + 1, k + 1, k + GX + 2, k + GX + 1);
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2)); geo.setIndex(idx);
    const base = { side: T.DoubleSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: VS };
    const un = { m: { value: textures[n] }, a: { value: 1 }, off: { value: new T.Vector2() } };
    const mesh = new T.Mesh(geo, new T.ShaderMaterial({ ...base, premultipliedAlpha: true, uniforms: un, fragmentShader: 'varying vec2 u;uniform sampler2D m;uniform float a;void main(){vec4 c=texture2D(m,u);gl_FragColor=vec4(c.rgb*c.a,c.a)*a;}' }));
    const shade = new T.Mesh(geo, new T.ShaderMaterial({ ...base, uniforms: { m: un.m, a: un.a, off: { value: new T.Vector2(4, 9) } }, fragmentShader: 'varying vec2 u;uniform sampler2D m;uniform float a;void main(){gl_FragColor=vec4(0.,0.,0.,texture2D(m,u).a*a);}' }));
    mesh.frustumCulled = shade.frustumCulled = false; mesh.visible = shade.visible = false;
    return { S, E, W, F, rest, w, geo, mesh, shade, N };
  });
  return { poses, rest: poses[list.findIndex(q => q.n.endsWith('rest'))], cur: 0, prev: -1, fade: 1, meshes: poses.map(p => p.mesh), shades: poses.map(p => p.shade) };
}
function bone(a0, b0, a1, b1, sc) { const d0 = sub(b0, a0), d1 = sub(b1, a1), l0 = len(d0), l1 = len(d1), u0 = nrm(d0), u1 = nrm(d1), s = l1 / l0, v = sc ? clamp(s, .8, 1.25) : 1; return (x, y, o) => { const rx = x - a0[0], ry = y - a0[1], al = (rx * u0[0] + ry * u0[1]) * s, n = (-rx * u0[1] + ry * u0[0]) * v; o[0] = a1[0] + u1[0] * al - u1[1] * n; o[1] = a1[1] + u1[1] * al + u1[0] * n; }; }
const o1 = [0, 0], o2 = [0, 0], o3 = [0, 0];
function bend(p, S, E, W, F) {
  const b1 = bone(p.S, p.E, S, E), b2 = bone(p.E, p.W, E, W), b3 = bone(p.W, p.F, W, F, true), P = p.geo.attributes.position.array, sx = S[0] - p.S[0], sy = S[1] - p.S[1];
  for (let k = 0; k < p.N; k++) {
    const x = p.rest[k * 2], y = p.rest[k * 2 + 1], w0 = p.w[k * 3], a = p.w[k * 3 + 1], b = p.w[k * 3 + 2]; b1(x, y, o1); b2(x, y, o2); b3(x, y, o3);
    P[k * 3] = lerp(lerp(lerp(o1[0], x + sx, w0), o2[0], a), o3[0], b); P[k * 3 + 1] = lerp(lerp(lerp(o1[1], y + sy, w0), o2[1], a), o3[1], b);
  }
  p.geo.attributes.position.needsUpdate = true;
}
/** tip: where the fingertips must be; lean: shift of the shoulders; lift: how high the hand is (px). */
export function drawPoseArm(A, tip, lean, lift, dt) {
  const dist = A.poses.map(p => Math.hypot(tip[0] - p.F[0], (tip[1] - p.F[1]) * 1.25));
  let n = 0; dist.forEach((d, i) => { if (d < dist[n]) n = i; });
  if (n !== A.cur && dist[n] < dist[A.cur] * .82 && A.fade >= 1) { A.prev = A.cur; A.cur = n; A.fade = 0; }
  A.fade = Math.min(1, A.fade + dt / .13);
  // skeleton for this position, blended from every pose; the hand does not go further than its photographs allow
  const reach = 135; if (dist[n] > reach) { const f = A.poses[n].F, k = reach / dist[n]; tip = [lerp(f[0], tip[0], k), lerp(f[1], tip[1], k)]; }
  let tw = 0; const S = [0, 0], E = [0, 0], W = [0, 0];
  A.poses.forEach((p, i) => { const w = 1 / Math.pow(dist[i] * dist[i] + 500, 1.6), dx = tip[0] - p.F[0], dy = tip[1] - p.F[1]; tw += w; S[0] += p.S[0] * w; S[1] += p.S[1] * w; E[0] += (p.E[0] + dx * .16) * w; E[1] += (p.E[1] + dy * .07) * w; W[0] += (p.W[0] + dx * .7) * w; W[1] += (p.W[1] + dy * .55) * w; });
  for (const q of [S, E, W]) { q[0] /= tw; q[1] /= tw; }
  S[0] += lean[0]; S[1] += lean[1]; E[0] += lean[0] * .6; E[1] += lean[1] * .5; W[1] -= lift * .8;
  const F = [tip[0], tip[1] - lift];
  A.poses.forEach((p, i) => {
    const on = i === A.cur || (i === A.prev && A.fade < 1); p.mesh.visible = p.shade.visible = on; if (!on) return;
    bend(p, S, E, W, F); p.mesh.material.uniforms.a.value = i === A.cur ? ss(A.fade) : 1 - ss((A.fade - .55) / .45); p.mesh.renderOrder = i === A.cur ? 1 : 0;
    p.shade.material.uniforms.off.value.set(4 + lift * .2, 9 + lift * 1.5);
  });
}
