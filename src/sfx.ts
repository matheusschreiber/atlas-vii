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

export const sfx = {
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
  /** Paper page turn. */
  page() {
    noise(0.09, 0.035, 4200);
    setTimeout(() => noise(0.05, 0.02, 2600), 70);
  },
};
