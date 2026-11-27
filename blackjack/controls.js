/* Hands-free play: voice commands (Web Speech API) and webcam gestures (MediaPipe
 * HandLandmarker, runs locally in the browser). Talks to the table through window.BJTable. */
const $ = s => document.querySelector(s);
const panel = $('#ctrlPanel');
const LABEL = { hit: 'Tirer', stand: 'Rester', double: 'Doubler', split: 'Partager', surrender: 'Abandonner', yes: 'Oui', no: 'Non', deal: 'Distribuer', rebet: 'Remiser' };

function refreshPanel() {
  panel.hidden = !(voice.on || cam.on);
  $('#btnMic').classList.toggle('off', !voice.on);
  $('#btnCam').classList.toggle('off', !cam.on);
}
function flash(elm) { elm.classList.add('fire'); setTimeout(() => elm.classList.remove('fire'), 900); }
const table = () => window.BJTable;

// ============================================================== voice
const PATTERNS = [
  ['surrender', /\b(abandon|abandonne|abandonner|j abandonne)\b/g],
  ['double', /\b(double|doubler|doubles|je double)\b/g],
  ['split', /\b(partage|partager|partages|split|separe|separer)\b/g],
  ['hit', /\b(carte|cartes|tire|tirer|tires|encore|hit|une autre)\b/g],
  ['stand', /\b(reste|rester|restes|stop|servi|stand|c est bon|ca me va)\b/g],
  ['rebet', /\b(remise|remiser|meme mise)\b/g],
  ['deal', /\b(distribue|distribuer|distribuez|donne|donnez|c est parti|on joue)\b/g],
  ['yes', /\b(oui|ouais|yes|even money|assure|assurer|j assure)\b/g],
  ['no', /\b(non|no|pas d assurance)\b/g],
];
const norm = t => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ');
function parseCommands(text) {
  const t = ' ' + norm(text) + ' ', found = [];
  for (const [cmd, re] of PATTERNS) { re.lastIndex = 0; let m; while ((m = re.exec(t))) found.push({ cmd, at: m.index }); }
  // a word can only match once (« remise » is not also « mise »…)
  found.sort((a, b) => a.at - b.at);
  return found.filter((f, k) => k === 0 || f.at !== found[k - 1].at).map(f => f.cmd)
    .filter((c, k, a) => k === 0 || c !== a[k - 1]); // « encore une carte » is one hit, not two
}

const voice = { on: false, rec: null, used: new Map() };
const micState = $('#micState');
function micShow(html) { micState.hidden = false; micState.innerHTML = html; }
function startVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { micShow('🎤 La reconnaissance vocale n’est pas disponible dans ce navigateur (utilisez Chrome, Edge ou Safari).'); panel.hidden = false; return; }
  const rec = new SR();
  rec.lang = 'fr-FR'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i], text = res[0].transcript;
      const cmds = parseCommands(text);
      const done = voice.used.get(i) || 0;
      let shown = `🎤 « <b>${text.trim().slice(-60)}</b> »`;
      for (let k = done; k < cmds.length; k++) {
        // ignore what the dealer's own synthesized voice says
        const r = window.speechSynthesis && speechSynthesis.speaking ? null : table() && table().command(cmds[k]);
        if (r) { shown += ` → <b>${r}</b>`; flash(micState); }
      }
      voice.used.set(i, cmds.length);
      micShow(shown);
    }
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { micShow('🎤 Micro refusé. Autorisez-le dans le navigateur.'); voice.on = false; refreshPanel(); panel.hidden = false; }
    else if (e.error === 'network') micShow('🎤 Pas de connexion au service de reconnaissance vocale.');
  };
  rec.onend = () => { voice.used = new Map(); if (voice.on) setTimeout(() => { try { rec.start(); } catch {} }, 250); };
  try { rec.start(); } catch {}
  voice.rec = rec; voice.on = true;
  micShow('🎤 J’écoute… dites « carte », « reste », « double »…');
  refreshPanel();
}
function stopVoice() { voice.on = false; try { voice.rec && voice.rec.stop(); } catch {} voice.rec = null; micState.hidden = true; refreshPanel(); }
$('#btnMic').addEventListener('click', () => (voice.on ? stopVoice() : startVoice()));

// ============================================================== camera gestures
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const cam = { on: false, stream: null, lm: null, raf: 0, hist: [], pose: null, poseSince: 0, cool: 0, lastT: -1 };
const gState = $('#gestState'), video = $('#camVideo'), canvas = $('#camCanvas'), cctx = canvas.getContext('2d');
function gShow(html, bar) { gState.hidden = false; gState.innerHTML = html + (bar != null ? `<div class="bar" style="width:${Math.round(bar * 100)}%"></div>` : ''); }

async function startCam() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { gShow('📷 Caméra indisponible (il faut HTTPS ou localhost).'); panel.hidden = false; return; }
  cam.on = true; refreshPanel();
  gShow('📷 Chargement du modèle de détection des mains…');
  try {
    if (!cam.lm) {
      const vision = await import(`${MP}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(`${MP}/wasm`);
      const opts = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .6, minTrackingConfidence: .5 });
      try { cam.lm = await vision.HandLandmarker.createFromOptions(files, opts('GPU')); }
      catch { cam.lm = await vision.HandLandmarker.createFromOptions(files, opts('CPU')); }
    }
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    if (!cam.on) { stopCam(); return; }
    video.srcObject = cam.stream; await video.play();
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    panel.querySelector('.cam').hidden = false;
    gShow('📷 Montrez votre main à la caméra.');
    loop();
  } catch (err) {
    console.error(err);
    gShow('📷 ' + (err.name === 'NotAllowedError' ? 'Caméra refusée. Autorisez-la dans le navigateur.' : 'Impossible de démarrer : ' + err.message));
    cam.on = false; refreshPanel(); panel.hidden = false;
  }
}
function stopCam() {
  cam.on = false; cancelAnimationFrame(cam.raf);
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.stream = null; panel.querySelector('.cam').hidden = true; gState.hidden = true; refreshPanel();
}
$('#btnCam').addEventListener('click', () => (cam.on ? stopCam() : startCam()));

const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function classify(L) {
  const size = d(L[0], L[9]);
  const ext = (tip, pip) => d(L[tip], L[0]) > d(L[pip], L[0]) * 1.12;
  const i = ext(8, 6), m = ext(12, 10), r = ext(16, 14), p = ext(20, 18);
  if (i && m && r && p) return 'open';
  if (i && m && !r && !p) return 'v';
  if (i && !m && !r && !p) return 'one';
  if (!i && !m && !r && !p) {
    const up = L[2].y - L[4].y, side = Math.abs(L[4].x - L[2].x);
    if (up > size * .45 && up > side) return 'up';
    if (-up > size * .45 && -up > side) return 'down';
    return 'fist';
  }
  return 'other';
}
const HOLD = { one: 'double', v: 'split', up: 'yes', down: 'no', open: 'deal' };
const POSE_TXT = { open: '🖐️ main ouverte', v: '✌️ V', one: '☝️ un doigt', up: '👍', down: '👎', fist: '✊ poing', other: '…' };

function fire(cmd, how) {
  const r = table() && table().command(cmd);
  if (!r) return false;
  cam.cool = performance.now() + 1400; cam.hist = []; cam.poseSince = performance.now();
  gShow(`📷 ${how} → <b>${r}</b>`); flash(gState);
  return true;
}
/** Number of direction reversals in a 1-D track, ignoring wiggles smaller than `min`. */
function reversals(vals, min) {
  let n = 0, dir = 0, hi = vals[0], lo = vals[0];
  for (const v of vals) {
    if (dir >= 0) { if (v > hi) hi = v; if (hi - v > min) { if (dir === 1) n++; dir = -1; lo = v; continue; } }
    if (dir <= 0) { if (v < lo) lo = v; if (v - lo > min) { if (dir === -1) n++; dir = 1; hi = v; } }
  }
  return n;
}
function firstMove(vals, min) { // +1 if the track first moved up in value (down on screen), -1 otherwise
  for (const v of vals) { if (v - vals[0] > min) return 1; if (vals[0] - v > min) return -1; }
  return 0;
}
function analyse(L, now) {
  const pts = [0, 5, 9, 13, 17].map(k => L[k]);
  const c = { x: pts.reduce((a, p) => a + p.x, 0) / 5, y: pts.reduce((a, p) => a + p.y, 0) / 5 };
  const size = d(L[0], L[9]);
  cam.hist.push({ t: now, x: c.x, y: c.y, s: size });
  cam.hist = cam.hist.filter(h => now - h.t < 1100);
  const pose = classify(L);
  if (pose !== cam.pose) { cam.pose = pose; cam.poseSince = now; }

  const T = table(); if (!T) return;
  const active = T.phase() === 'betting' || T.awaitingPlayer();
  if (!active) { gShow(`📷 ${POSE_TXT[pose]} · en attente de votre tour`); return; }
  if (now < cam.cool) return;

  const H = cam.hist, s = H.reduce((a, h) => a + h.s, 0) / H.length;
  const xs = H.map(h => h.x / s), ys = H.map(h => h.y / s);
  const rx = Math.max(...xs) - Math.min(...xs), ry = Math.max(...ys) - Math.min(...ys);

  // stand: palm waved side to side
  if (H.length > 6 && rx > 1.0 && rx > ry * 1.6 && (reversals(xs, .35) >= 2 || (reversals(xs, .5) >= 1 && rx > 1.5))) { if (fire('stand', 'balayage')) return; }
  // hit: tap — hand goes down then comes back up
  if (H.length > 6 && ry > .55 && ry > rx * 1.4 && firstMove(ys, .25) === 1 && reversals(ys, .3) >= 1) { if (fire('hit', 'tapotement')) return; }

  // held static poses
  const still = rx < .45 && ry < .45;
  const held = now - cam.poseSince;
  const cmd = HOLD[pose];
  if (cmd && still) {
    const need = 700, prog = Math.min(1, held / need);
    gShow(`📷 ${POSE_TXT[pose]} → ${LABEL[cmd]}`, prog);
    if (held >= need) { if (!fire(cmd, POSE_TXT[pose])) { cam.poseSince = now + 600; } }
  } else gShow(`📷 ${POSE_TXT[pose]}`);
}

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
function drawHand(L) {
  const w = canvas.width, h = canvas.height;
  cctx.clearRect(0, 0, w, h);
  if (!L) return;
  cctx.lineWidth = 3; cctx.strokeStyle = 'rgba(255,212,0,.85)';
  for (const [a, b] of BONES) { cctx.beginPath(); cctx.moveTo(L[a].x * w, L[a].y * h); cctx.lineTo(L[b].x * w, L[b].y * h); cctx.stroke(); }
  cctx.fillStyle = '#fff';
  for (const p of L) { cctx.beginPath(); cctx.arc(p.x * w, p.y * h, 3.5, 0, 7); cctx.fill(); }
}
function loop() {
  if (!cam.on) return;
  cam.raf = requestAnimationFrame(loop);
  if (video.readyState < 2 || video.currentTime === cam.lastT) return;
  cam.lastT = video.currentTime;
  const now = performance.now();
  const res = cam.lm.detectForVideo(video, now);
  const L = res.landmarks && res.landmarks[0];
  drawHand(L);
  if (L) analyse(L, now);
  else { cam.hist = []; cam.pose = null; if (now > cam.cool) gShow('📷 Aucune main détectée'); }
}
