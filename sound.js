// Harp plucks via Tone.js + recorded harp samples (vendor/samples/harp, CC BY 3.0).
// One note per touch — it rings out and decays on its own; holding the pinch doesn't sustain it.
// Everything is local: no samples or code load from the internet.

const SOUND = {
  volume:  -6,     // dB master
  reverb:  0.3,    // wet mix — 0 = dry
  decay:   3.5,    // reverb tail (s)
  ring:    3,      // how long a pluck is allowed to ring before release (s)
  release: 1.2,    // fade after `ring` (s)
  spread:  0.35,   // stereo: left hand pans this far left, right hand this far right
};

// sampled notes on disk — Tone.Sampler pitch-shifts between them for every other note
const HARP_NOTES = ['D2', 'F2', 'A2', 'C3', 'E3', 'G3', 'B3', 'D4', 'F4', 'A4', 'C5', 'E5', 'G5', 'B5'];

const Sound = {
  started: false, loaded: false, hands: {},

  // must be called from a user gesture (click / key) — browser autoplay rule
  async init() {
    if (this.started) { Tone.context.resume(); return; }
    this.started = true;
    await Tone.start();
    const out = new Tone.Limiter(-1).toDestination();
    this.out = out;   // record.js taps this for the video's soundtrack
    this.meter = new Tone.Meter({ normalRange: true, smoothing: 0.5 });   // live level for the visuals
    out.connect(this.meter);
    const verb = new Tone.Reverb({ decay: SOUND.decay, wet: SOUND.reverb }).connect(out);
    Tone.Destination.volume.value = SOUND.volume;
    const urls = Object.fromEntries(HARP_NOTES.map(n => [n, `${n}.mp3`]));
    let pending = 2;
    for (const side of ['left', 'right']) {
      // per hand: harp → brightness filter → pan → reverb
      const pan = new Tone.Panner(side === 'left' ? -SOUND.spread : SOUND.spread).connect(verb);
      const filter = new Tone.Filter({ type: 'lowpass', frequency: 6000, rolloff: -12 }).connect(pan);
      const harp = new Tone.Sampler({
        urls, baseUrl: 'vendor/samples/harp/', release: SOUND.release,
        onload: () => { if (--pending === 0) this.loaded = true; },
      }).connect(filter);
      this.hands[side] = { harp, filter };
    }
  },

  get on() { return this.loaded && Tone.context.state === 'running'; },
  // 0–1-ish loudness of everything playing (incl. reverb tail)
  level() { return this.meter ? Math.max(0, this.meter.getValue()) : 0; },

  get status() { return !this.started ? 'off' : this.loaded ? 'on' : 'loading harp…'; },

  // side 'left'|'right', freq Hz, bright 0–1 (hand height), force 0–1
  pluck(side, freq, bright = 0.6, force = 0.8) {
    if (!this.on) return;
    const h = this.hands[side];
    h.filter.frequency.rampTo(800 + bright * bright * 9000, 0.03);
    h.harp.triggerAttackRelease(freq, SOUND.ring, Tone.now(), force);
  },
};
