// Recorder: R starts / stops. Saves a .webm of the canvas + the harp sound.
// While recording, the canvas hides hints/debug; the red "REC" label is a DOM element, so it is NOT in the video.
// Convert to mp4 afterwards with ffmpeg (see the commands in the chat / SESSIONS).

const REC_SETTINGS = {
  fps:     60,
  bitrate: 16_000_000,   // bits/s — high, so stills pulled from the video stay sharp
};

const REC = {
  on: false, rec: null, chunks: [], started: 0,

  label: (() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:14px;left:14px;padding:6px 12px;border-radius:999px;' +
      'background:rgba(200,20,20,.9);color:#fff;font:600 13px system-ui;z-index:10;display:none;pointer-events:none';
    document.addEventListener('DOMContentLoaded', () => document.body.appendChild(el));
    return el;
  })(),

  flash(msg) {
    this.label.textContent = msg; this.label.style.display = 'block';
    clearTimeout(this._t); this._t = setTimeout(() => { if (!this.on) this.label.style.display = 'none'; }, 2500);
  },

  toggle() { this.on ? this.stop() : this.start(); },

  start() {
    const canvas = document.querySelector('canvas');
    if (!canvas) return;
    if (!Sound.out) { this.flash('click once to start sound, then press R'); return; }
    const stream = canvas.captureStream(REC_SETTINGS.fps);
    // tap the master output (after the limiter) into a stream the recorder can read
    const dest = Tone.getContext().rawContext.createMediaStreamDestination();
    Sound.out.connect(dest);
    this.dest = dest;
    dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));

    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find(t => MediaRecorder.isTypeSupported(t));
    this.chunks = [];
    this.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: REC_SETTINGS.bitrate });
    this.rec.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.onstop = () => this.save();
    this.rec.start(1000);
    this.on = true; this.started = performance.now();
    this.tick();
  },

  tick() {
    if (!this.on) return;
    const s = Math.floor((performance.now() - this.started) / 1000);
    this.label.textContent = `● REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}  (R to stop)`;
    this.label.style.display = 'block';
    setTimeout(() => this.tick(), 250);
  },

  stop() {
    this.on = false;
    this.rec.stop();
    try { Sound.out.disconnect(this.dest); } catch (e) {}
  },

  save() {
    const blob = new Blob(this.chunks, { type: 'video/webm' });
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = URL.createObjectURL(blob); a.download = `glow-bars-${stamp}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this.flash(`saved ${a.download}`);
  },
};
