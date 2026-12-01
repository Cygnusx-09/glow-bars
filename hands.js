// Hand tracking → window.HANDS  (runs fully local: library, wasm and model are in /vendor)
//   HANDS.hands = [{ id, x, y, open, pts }]   x,y: 0–1 mirrored screen space, open: 0 fist … 1 open palm
//   HANDS.status = human-readable state for the on-screen hint
import { HandLandmarker, FilesetResolver } from './vendor/mediapipe/vision_bundle.js';

// ── Tunables ──────────────────────────────────────────────
const FIST_RATIO = 1.15;  // fingertip-to-wrist ÷ palm size when fully closed
const OPEN_RATIO = 1.85;  // … when fully open
const MIN_CUTOFF = 1.5;   // One Euro: lower = steadier when still, more lag
const BETA       = 1.2;   // One Euro: higher = less lag on fast moves
const LOST_MS    = 250;   // forget a hand's filter after this long unseen
const PINCH_ON   = 0.32;  // thumb–fingertip gap ÷ palm size to start a pinch
const PINCH_OFF  = 0.45;  // … to release it (gap between the two = no flicker at the edge)
const SWAP_HANDS = false; // flip if your left/right come out reversed
// ─────────────────────────────────────────────────────────

const H = window.HANDS;
const video = document.createElement('video');
video.playsInline = true; video.muted = true;
H.video = video;

// One Euro filter: smooths jitter when still, stays responsive when moving fast
class OneEuro {
  constructor(minCutoff, beta, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff }); this.x = null; }
  static a(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.dx = 0; this.t = t; return x; }
    const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.a(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.a(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

const filters = new Map();   // per hand label → { x, y, open, seen }
const filtersFor = id => {
  if (!filters.has(id)) filters.set(id, {
    x: new OneEuro(MIN_CUTOFF, BETA), y: new OneEuro(MIN_CUTOFF, BETA), open: new OneEuro(1, 0.3), seen: 0,
  });
  return filters.get(id);
};

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const PALM = [0, 5, 9, 13, 17], TIPS = [8, 12, 16, 20];

function process(res, now) {
  const out = [];
  res.landmarks.forEach((lm, i) => {
    const id = res.handednesses[i]?.[0]?.categoryName ?? String(i);
    const w = res.worldLandmarks[i];           // metric 3D — openness is rotation/distance invariant
    const size = d3(w[0], w[9]);
    const ratio = TIPS.reduce((s, k) => s + d3(w[k], w[0]), 0) / TIPS.length / size;
    const rawOpen = Math.min(1, Math.max(0, (ratio - FIST_RATIO) / (OPEN_RATIO - FIST_RATIO)));
    const px = PALM.reduce((s, k) => s + lm[k].x, 0) / PALM.length;
    const py = PALM.reduce((s, k) => s + lm[k].y, 0) / PALM.length;
    const f = filtersFor(id); f.seen = now;
    // pinch: thumb tip (4) to each fingertip, hysteresis per finger
    f.pinch = f.pinch || [false, false, false, false];
    const gaps = TIPS.map(k => d3(w[4], w[k]) / size);
    gaps.forEach((g, j) => { f.pinch[j] = f.pinch[j] ? g < PINCH_OFF : g < PINCH_ON; });
    // MediaPipe labels assume a mirrored selfie image; ours isn't, so its "Left" is your right hand
    const side = (id === 'Left') !== SWAP_HANDS ? 'right' : 'left';
    out.push({
      id, side,
      pinch: [...f.pinch],      // [index, middle, ring, pinky]
      gaps,
      x: f.x.filter(1 - px, now),               // mirror so it behaves like a mirror
      y: f.y.filter(py, now),
      open: f.open.filter(rawOpen, now),
      pts: lm.map(p => ({ x: 1 - p.x, y: p.y })),
    });
  });
  for (const [id, f] of filters) if (now - f.seen > LOST_MS) filters.delete(id);
  H.hands = out;
}

async function createLandmarker(fileset, delegate) {
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: './vendor/models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2,
  });
}

async function init() {
  try {
    H.status = 'loading hand model…';
    const fileset = await FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');
    let lm;
    try { lm = await createLandmarker(fileset, 'GPU'); }
    catch { lm = await createLandmarker(fileset, 'CPU'); }

    H.status = 'allow camera access…';
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }, audio: false,
    });
    await video.play();
    H.status = 'show your hands — touch thumb to a finger to play, hold to sustain, raise hand = brighter';
    H.ready = true;

    let lastTime = -1;
    const loop = () => {
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        const now = performance.now();
        process(lm.detectForVideo(video, now), now);
      }
      requestAnimationFrame(loop);
    };
    loop();
  } catch (e) {
    H.status = `no camera (${e.name || 'error'}) — keys A S D F · J K L ; play the notes`;
  }
}

init();
