/**
 * Tiny Web Audio synth used for the click / clunk / beep sounds that make
 * the dashboard feel tactile. All sounds are generated on the fly — no
 * asset downloads required.
 */

let ctx: AudioContext | null = null;
let muted = false;
let volume = 1; // master volume, 0..1

function ac(): AudioContext {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function setMuted(v: boolean) {
  muted = v;
}
export function isMuted() {
  return muted;
}
export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
}
export function getVolume() {
  return volume;
}

interface ToneOpts {
  freq: number;
  type?: OscillatorType;
  duration?: number;
  gain?: number;
  attack?: number;
  release?: number;
  freqEnd?: number;
}

function tone({ freq, type = 'square', duration = 0.08, gain = 0.08, attack = 0.002, release = 0.05, freqEnd }: ToneOpts) {
  if (muted) return;
  const a = ac();
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime);
  if (freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), a.currentTime + duration);
  }
  g.gain.setValueAtTime(0, a.currentTime);
  g.gain.linearRampToValueAtTime(gain * volume, a.currentTime + attack);
  g.gain.linearRampToValueAtTime(0.0001, a.currentTime + attack + duration + release);
  osc.connect(g).connect(a.destination);
  osc.start();
  osc.stop(a.currentTime + attack + duration + release + 0.02);
}

function noise(duration = 0.06, gain = 0.05, filterHz = 1200) {
  if (muted) return;
  const a = ac();
  const buf = a.createBuffer(1, a.sampleRate * duration, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterHz;
  const g = a.createGain();
  g.gain.value = gain * volume;
  src.connect(filter).connect(g).connect(a.destination);
  src.start();
  src.stop(a.currentTime + duration + 0.02);
}

/** Vowel formants (F1, F2) used to make radio babble sound vaguely like speech. */
const VOWELS: [number, number][] = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720], [440, 1020]];

/** Cut the radio voice that is playing, if any. */
let hush: () => void = () => {};

/**
 * Radio gibberish: syllables of a buzzy voice pushed through random vowel
 * formants and a narrow "radio" band, over a bed of static, with a squelch
 * click at each end. `pitch` sets the speaker's voice (Hz), `seconds` the length.
 */
function babble(seconds: number, pitch: number) {
  hush();   // one radio, one voice at a time
  if (muted) return;
  const a = ac();
  const t0 = a.currentTime + 0.02;
  const out = a.createGain();
  out.gain.value = volume;
  // the radio: a narrow band, slightly overdriven
  const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380;
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800;
  const drive = a.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 2.2); }
  drive.curve = curve;
  hp.connect(lp).connect(drive).connect(out).connect(a.destination);
  hush = () => {
    hush = () => {};
    out.gain.setTargetAtTime(0, a.currentTime, 0.015);
    window.setTimeout(() => out.disconnect(), 120);
  };

  // static bed + squelch clicks
  const len = seconds + 0.25;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate);
  const d = buf.getChannelData(0);
  const sq = Math.floor(a.sampleRate * 0.05);
  for (let i = 0; i < d.length; i++) {
    const edge = i < sq || i > d.length - sq ? 0.9 : 0.06;   // loud burst at key-up / key-down
    d[i] = (Math.random() * 2 - 1) * edge;
  }
  const hiss = a.createBufferSource();
  hiss.buffer = buf;
  const hissGain = a.createGain(); hissGain.gain.value = 0.05;
  hiss.connect(hissGain).connect(hp);
  hiss.start(t0);

  // syllables
  let t = t0 + 0.07;
  const end = t0 + seconds;
  while (t < end - 0.05) {
    const dur = 0.06 + Math.random() * 0.12;
    const [f1, f2] = VOWELS[Math.floor(Math.random() * VOWELS.length)];
    const osc = a.createOscillator();
    osc.type = 'sawtooth';
    const p = pitch * (0.85 + Math.random() * 0.35);
    osc.frequency.setValueAtTime(p, t);
    osc.frequency.linearRampToValueAtTime(p * (0.9 + Math.random() * 0.25), t + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.015);
    g.gain.setValueAtTime(0.11, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    for (const [f, q, lvl] of [[f1, 6, 1], [f2, 9, 0.6]] as const) {
      const bp = a.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.9 + Math.random() * 0.2);
      bp.Q.value = q;
      const fg = a.createGain(); fg.gain.value = lvl * 3;
      osc.connect(bp).connect(fg).connect(g);
    }
    g.connect(hp);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    // short gaps between syllables, longer ones between "words"
    t += dur + (Math.random() < 0.25 ? 0.09 + Math.random() * 0.08 : 0.015);
  }
}

export const sfx = {
  /** Crew radio transmission: gibberish speech for `seconds`, in a voice at `pitch` Hz. */
  babble(seconds: number, pitch = 140) {
    babble(seconds, pitch);
  },
  /** Cut the crew radio voice short. */
  babbleStop() {
    hush();
  },
  buttonDown() {
    tone({ freq: 320, type: 'square', duration: 0.03, gain: 0.06 });
    noise(0.03, 0.03, 2400);
  },
  buttonUp() {
    tone({ freq: 220, type: 'square', duration: 0.025, gain: 0.05 });
  },
  toggleOn() {
    tone({ freq: 180, freqEnd: 640, type: 'square', duration: 0.06, gain: 0.05 });
    noise(0.02, 0.02, 3000);
  },
  toggleOff() {
    tone({ freq: 480, freqEnd: 140, type: 'square', duration: 0.06, gain: 0.05 });
    noise(0.02, 0.02, 1500);
  },
  /** Welding torch hiss; call in short bursts while the arc is lit. */
  sizzle(intensity = 0.5) {
    noise(0.08, 0.02 + 0.03 * intensity, 2600 + Math.random() * 2800);
  },
  /** Torch arcing on bare plate, off the seam. */
  sputter() {
    noise(0.03, 0.025, 1300 + Math.random() * 600);
  },
  /** The weld burns through the plate. */
  burnThrough() {
    noise(0.3, 0.1, 420);
    tone({ freq: 140, freqEnd: 45, type: 'sawtooth', duration: 0.22, gain: 0.06 });
  },
  /** A seam is sealed. */
  seamDone() {
    tone({ freq: 660, type: 'sine', duration: 0.08, gain: 0.05 });
    setTimeout(() => tone({ freq: 990, type: 'sine', duration: 0.14, gain: 0.05 }), 110);
  },
  tick() {
    tone({ freq: 900, type: 'square', duration: 0.01, gain: 0.03 });
  },
  clunk() {
    tone({ freq: 90, type: 'triangle', duration: 0.09, gain: 0.09 });
    noise(0.05, 0.04, 400);
  },
  beep() {
    tone({ freq: 1200, type: 'sine', duration: 0.08, gain: 0.05 });
  },
  warn() {
    tone({ freq: 660, type: 'square', duration: 0.12, gain: 0.06 });
    setTimeout(() => tone({ freq: 660, type: 'square', duration: 0.12, gain: 0.06 }), 160);
  },
  radio() {
    tone({ freq: 720, type: 'sine', duration: 0.04, gain: 0.05 });
    tone({ freq: 1080, type: 'sine', duration: 0.05, gain: 0.04 });
  },
  latch() {
    noise(0.04, 0.05, 800);
    tone({ freq: 140, type: 'triangle', duration: 0.05, gain: 0.06 });
  },
  /** Metal tray rumbling along its rails. */
  slide(opening: boolean) {
    if (muted) return;
    const a = ac();
    const dur = opening ? 0.42 : 0.3;
    const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      // rattle: noise modulated by a fast ripple, fading in and out
      const env = Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.sin(t * 90));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = a.createBufferSource();
    src.buffer = buf;
    const filter = a.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(opening ? 380 : 900, a.currentTime);
    filter.frequency.exponentialRampToValueAtTime(opening ? 900 : 380, a.currentTime + dur);
    const g = a.createGain();
    g.gain.value = 0.09 * volume;
    src.connect(filter).connect(g).connect(a.destination);
    src.start();
  },
  /** A cheer from the operator: a two-note whistle and a few claps. */
  cheer() {
    tone({ freq: 1300, freqEnd: 2100, type: 'sine', duration: 0.11, gain: 0.05 });
    setTimeout(() => tone({ freq: 1500, freqEnd: 2500, type: 'sine', duration: 0.16, gain: 0.05 }), 140);
    for (let i = 0; i < 4; i++) setTimeout(() => noise(0.035, 0.07, 1500 + Math.random() * 900), 330 + i * 95 + Math.random() * 25);
  },
  /**
   * Sticky tape peeling off a panel: the adhesive lets go in a dense crackle
   * of tiny clicks that speeds up as the strip comes away, over a thin
   * tearing hiss, then the paper flaps free.
   */
  peel() {
    if (muted) return;
    const a = ac();
    const dur = 0.34 + Math.random() * 0.08;
    const n = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, n, a.sampleRate);
    const data = buf.getChannelData(0);
    let ring = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // clicks get denser as the peel speeds up, and stop when it comes free
      const rate = t < 0.9 ? 0.0025 + 0.02 * t * t : 0.0006;
      if (Math.random() < rate) ring += (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.65);
      ring *= 0.78;                                                   // each click is a sharp tick
      const env = t < 0.88 ? 0.35 + 0.65 * (t / 0.88) : Math.max(0, 1 - (t - 0.88) / 0.12);
      const hiss = (Math.random() * 2 - 1) * 0.09 * env;               // the thin tearing bed
      data[i] = (ring + hiss) * env;
    }
    const src = a.createBufferSource();
    src.buffer = buf;
    const hp = a.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const bp = a.createBiquadFilter();
    bp.type = 'peaking';
    bp.Q.value = 0.9;
    bp.gain.value = 6;
    bp.frequency.setValueAtTime(2200, a.currentTime);
    bp.frequency.exponentialRampToValueAtTime(5200, a.currentTime + dur);   // pitch rises with the peel
    const g = a.createGain();
    g.gain.value = 0.22 * volume;
    src.connect(hp).connect(bp).connect(g).connect(a.destination);
    src.start();
    // the freed note flutters
    setTimeout(() => noise(0.05, 0.025, 650), dur * 1000 - 10);
  },
  /** A fault cleared: a rising chime, with an extra sparkle note when clean. */
  resolved(clean: boolean) {
    const notes = clean ? [784, 988, 1175, 1568] : [784, 988, 1175];
    notes.forEach((f, i) => setTimeout(() => {
      tone({ freq: f, type: 'sine', duration: 0.14, gain: 0.06, release: 0.25 });
      tone({ freq: f * 2, type: 'triangle', duration: 0.06, gain: 0.015, release: 0.15 });
    }, i * 95));
    // the rubber stamp landing
    setTimeout(() => { tone({ freq: 70, type: 'triangle', duration: 0.07, gain: 0.1 }); noise(0.07, 0.05, 300); }, 380);
  },
  /** Hull breach: a dying klaxon, a deep boom and the power winding down. */
  breach() {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => tone({ freq: 520, freqEnd: 300, type: 'sawtooth', duration: 0.35, gain: 0.06 }), i * 420);
    }
    setTimeout(() => {
      tone({ freq: 60, freqEnd: 28, type: 'sine', duration: 0.9, gain: 0.16, release: 0.4 });
      noise(0.6, 0.09, 220);
    }, 1300);
    setTimeout(() => tone({ freq: 420, freqEnd: 40, type: 'triangle', duration: 1.4, gain: 0.05, release: 0.3 }), 1500);
  },
  /** One Geiger-counter click. */
  geiger() {
    noise(0.012, 0.06 + Math.random() * 0.04, 3500 + Math.random() * 2500);
  },
  /** Proximity beeper blip. */
  ping(freq = 1100) {
    tone({ freq, type: 'sine', duration: 0.05, gain: 0.045, release: 0.04 });
  },
  /** Attitude alarm: a low, reedy two-note "bee-boo", nothing like the radar's high blip. Harsher when `urgent`. */
  attitude(urgent = false) {
    const opts = { type: (urgent ? 'sawtooth' : 'triangle') as OscillatorType, duration: 0.1, gain: urgent ? 0.05 : 0.08, release: 0.03 };
    tone({ freq: 523, ...opts });
    setTimeout(() => tone({ freq: 392, ...opts }), 150);
  },
  /** Telephone touch-tone (DTMF): every keypad key has its own pair of tones. */
  dtmf(key: string) {
    const ROWS = [697, 770, 852, 941];
    const COLS = [1209, 1336, 1477];
    const i = '123456789*0#'.indexOf(key);
    if (i < 0) return;
    const opts = { type: 'sine' as OscillatorType, duration: 0.11, gain: 0.035, release: 0.04 };
    tone({ freq: ROWS[Math.floor(i / 3)], ...opts });
    tone({ freq: COLS[i % 3], ...opts });
  },
  /** Keypad SEND: a rising transmit chirp. */
  keySend() {
    tone({ freq: 900, freqEnd: 1800, type: 'sine', duration: 0.12, gain: 0.05 });
    setTimeout(() => tone({ freq: 1800, type: 'sine', duration: 0.08, gain: 0.04 }), 130);
  },
  /** Keypad ERASE: a falling buzz. */
  keyErase() {
    tone({ freq: 480, freqEnd: 160, type: 'square', duration: 0.14, gain: 0.04 });
  },
  /** Breaker thrown, then an old filament bulb buzzing and stuttering into life. */
  bulbOn() {
    if (muted) return;
    // breaker clunk
    tone({ freq: 70, type: 'triangle', duration: 0.08, gain: 0.12 });
    noise(0.06, 0.07, 500);
    // filament "tink" and the mains buzz, stuttering with the flicker
    setTimeout(() => tone({ freq: 3200, type: 'sine', duration: 0.02, gain: 0.03 }), 120);
    const a = ac();
    const t0 = a.currentTime + 0.12;
    const hum = a.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 100;   // twice the mains frequency
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = a.createGain();
    // flicker envelope: matches the bulb's on/off stutter in the CSS
    const steps: [number, number][] = [[0, 0], [0.08, 0.05], [0.16, 0.005], [0.3, 0.045], [0.38, 0.004], [0.52, 0.05], [0.62, 0.02], [0.75, 0.04], [1.2, 0.025], [2.4, 0]];
    for (const [t, v] of steps) g.gain.linearRampToValueAtTime(v * volume, t0 + t);
    hum.connect(lp).connect(g).connect(a.destination);
    hum.start(t0);
    hum.stop(t0 + 2.5);
  },
  /** One console module powering up (pitch rises with its place in the sequence). */
  moduleOn(i: number) {
    noise(0.02, 0.04, 1800);                                        // relay click
    tone({ freq: 300 + i * 45, freqEnd: 520 + i * 55, type: 'sine', duration: 0.09, gain: 0.03 });
  },
  /** Everything winding down at the end of a watch. */
  powerDown() {
    tone({ freq: 70, type: 'triangle', duration: 0.08, gain: 0.1 });
    noise(0.05, 0.06, 450);
    tone({ freq: 620, freqEnd: 50, type: 'sawtooth', duration: 0.9, gain: 0.035, release: 0.2 });
  },
  /** One bolt backed out with a ratchet wrench. */
  ratchet() {
    for (let k = 0; k < 4; k++) setTimeout(() => noise(0.012, 0.07, 2600 + k * 200), k * 45);
    setTimeout(() => tone({ freq: 1900, freqEnd: 1500, type: 'triangle', duration: 0.05, gain: 0.04 }), 200);
  },
  /** A loose cover plate dropping away: scrape, then a metal clang. */
  plateDrop() {
    tone({ freq: 380, freqEnd: 180, type: 'sawtooth', duration: 0.25, gain: 0.03 });
    setTimeout(() => {
      tone({ freq: 210, type: 'triangle', duration: 0.5, gain: 0.09, release: 0.3 });
      tone({ freq: 523, type: 'sine', duration: 0.6, gain: 0.04, release: 0.4 });
      tone({ freq: 1307, type: 'sine', duration: 0.4, gain: 0.02, release: 0.3 });
      noise(0.08, 0.08, 700);
    }, 260);
  },
  /** Promotion: a short rising brass call. */
  promotion() {
    [392, 523, 659, 784].forEach((f, k) => setTimeout(() => tone({ freq: f, type: 'square', duration: k === 3 ? 0.5 : 0.14, gain: 0.04, release: 0.15 }), k * 140));
  },
  /** Paper page turn. */
  page() {
    noise(0.09, 0.035, 4200);
    setTimeout(() => noise(0.05, 0.02, 2600), 70);
  },
};
