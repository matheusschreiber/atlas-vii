/**
 * Per-fault feedback (rewards todo, part 3):
 *  - a rubber stamp in the manual's style when a fault clears:
 *    "RESOLVED · 0 errors · 14 s", its grade (S/A/B/C), the clean streak
 *    ("3× CLEAN") and what it paid
 *  - crew radio chatter: praise after a clean fix, a sharp word after a
 *    sloppy one, a shout when a fault goes CRITICAL or a streak breaks
 */
import { logRadio, radioMute, type RadioChannel } from './radiolog';
import { bus, el } from './utils';
import { sfx } from './sfx';
import { MEMORY_BONUS, formatCredits, info, type ClearedFault } from './shift';
import type { Pattern } from './faults';
import { crew, crewSay, type CrewId } from './crew';

/* ---- stamp ---------------------------------------------------------------- */

function stamp(c: ClearedFault) {
  const f = info(c.name);
  const wash = el('div', { class: 'screen-flash ok' });
  wash.addEventListener('animationend', () => wash.remove());

  // a paper slip with an inked rubber stamp on it, like the manual's stamps
  const s = el('div', { class: `resolve-stamp g-${c.grade}`, role: 'status' } as any);
  const ink = el('div', { class: 'rs-ink' }, [
    el('span', { class: 'rs-grade', textContent: c.grade }),
    el('span', { class: 'rs-body' }, [
      el('span', { class: 'rs-title', textContent: 'RESOLVED' }),
      el('span', { class: 'rs-meta', textContent: `${c.mistakes} ${c.mistakes === 1 ? 'error' : 'errors'} · ${Math.round(c.ms / 1000)} s` }),
    ]),
  ]);
  s.append(el('span', { class: 'rs-fault', textContent: `${f.code} · ${f.label}${c.mode === 'training' ? ' · training' : ''}` }), ink);
  if (c.streak >= 2) s.append(el('span', { class: 'rs-clean', textContent: `${c.streak}× CLEAN` }));
  else if (c.mistakes === 0) s.append(el('span', { class: 'rs-clean', textContent: 'CLEAN' }));
  // solved without opening the manual: a handwritten note in the margin
  if (c.memory) s.append(el('span', { class: 'rs-memory', textContent: c.mode === 'shift' ? `from memory! +${Math.round((MEMORY_BONUS - 1) * 100)}%` : 'from memory!' }));
  if (c.mode === 'shift' && c.pay > 0) {
    s.append(el('span', { class: 'rs-pay', textContent: `+${formatCredits(c.pay)}${c.mult > 1 ? ` (streak ×${c.mult.toFixed(2)})` : ''}` }));
  }
  s.addEventListener('animationend', (e) => { if (e.animationName === 'rs-out') s.remove(); });
  document.querySelectorAll('.resolve-stamp').forEach((old) => old.remove());
  document.body.append(wash, s);

  const con = document.querySelector<HTMLElement>('.console');
  document.querySelectorAll('.resolved-ring').forEach((old) => old.remove());
  if (con) {
    const r = con.getBoundingClientRect();
    const ring = el('div', { class: 'resolved-ring' });
    Object.assign(ring.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    ring.addEventListener('animationend', () => ring.remove());
    document.body.append(ring);
  }
}

/* ---- crew radio --------------------------------------------------------------- */

/** 'any' lets whoever is aboard speak up. */
type Who = CrewId | 'any';

/** Who answers for which fault: the officer whose station it touches. */
const OWNER: Record<Pattern, CrewId> = {
  sawtooth: 'holt', flatline: 'rios', spikes: 'rios', oscillation: 'holt', drift: 'okafor',
  overheat: 'holt', radiation: 'rios', collision: 'okafor', carrier: 'rios', gravity: 'okafor',
};

const LINES = {
  clean: [
    'Textbook. That is how it is done.',
    'Clean work, operator. Not a wasted move.',
    'Nice and tidy. I could get used to this.',
    'By the book and quick about it. Good.',
    'Smooth. You read that procedure like a native.',
  ],
  streak: [
    '{n} clean in a row. Keep that rhythm.',
    'That is {n} without a slip. The crew is watching.',
    '{n} straight. Do not get cocky now.',
  ],
  okay: [
    'Cleared. Took the long way round, but cleared.',
    'Fixed. Tighten it up next time.',
    'Stable again. Check the manual on that one.',
  ],
  sloppy: [
    'That was ugly, operator. You are burning hull.',
    'Cleared, but you fought the panel the whole way. Read the procedure.',
    'Too many slips. Next time it might not hold.',
    'We felt every one of those mistakes back here. Sharpen up.',
  ],
  critical: [
    'It is going critical! Get it under control!',
    'Alarms everywhere up here. Do something!',
    'This is getting dangerous. Follow the manual, now!',
  ],
  attitude: [
    'We are way off level! Trim her before she tears herself apart!',
    'Look at the horizon! The frame is groaning back here!',
    'She is rolling over on us! Levers, operator, now!',
    'Hull is creaking! Get the wings back on the line!',
  ],
  streakLost: [
    'And there goes the streak.',
    'Streak broken. Shake it off.',
  ],
};
const pickLine = (list: string[], n = 0) => list[Math.floor(Math.random() * list.length)].replace('{n}', String(n));

let radioBox: HTMLElement | null = null;
let radioTimer: number | undefined;
let typeTimer: number | undefined;
let lastCriticalAt = 0;

function radio(who: Who, text: string, tone: 'good' | 'warn' | 'bad' | 'info') {
  // the same radio call as every other crew line: face, colour and role; someone else speaks if they are ashore
  const aboard = crew.awake();
  if (!aboard.length) return;
  const id = who !== 'any' && aboard.some((c) => c.id === who) ? who : aboard[Math.floor(Math.random() * aboard.length)].id;
  crewSay(id, text, tone);
}

type Tone = 'good' | 'warn' | 'bad' | 'info';
/** Who is talking: a face for the header, their colour, and who they are talking to. */
export interface RadioOpts { portrait?: string; color?: string; to?: string; role?: string; channel?: RadioChannel; noLog?: boolean; /** Calls of one series are read out in full, however fast they come. */ series?: string }
interface RadioCall { name: string; pitch: number; text: string; tone: Tone; opts: RadioOpts }
const radioQueue: RadioCall[] = [];
let radioBusy = false;
/** A pile-up is cutting to its newest call: the short wait gathers the rest of the burst. */
let radioCutting = false;
const CUT_MS = 250;

/**
 * A radio call from anyone: `name` in the header, `pitch` (Hz) for the voice.
 * One call may wait for the current one, so a reply never cuts off the line it answers. When more
 * pile up, the radio cuts to the newest and skips the rest (they are all in the RADIO LOG).
 */
export function crewRadio(name: string, pitch: number, text: string, tone: Tone, opts: RadioOpts = {}) {
  if (!opts.noLog) logRadio({ name, text, tone, channel: opts.channel ?? 'general', color: opts.color, to: opts.to });
  const waiting = radioQueue[radioQueue.length - 1];
  const pileUp = waiting !== undefined && !(opts.series && waiting.opts.series === opts.series);
  if (pileUp) radioQueue.length = 0;
  radioQueue.push({ name, pitch, text, tone, opts });
  if (!radioBusy) nextCall();
  else if (pileUp && !radioCutting) {
    radioCutting = true;
    window.clearTimeout(radioTimer);
    radioTimer = window.setTimeout(nextCall, CUT_MS);
  }
}

/** Close the call on screen (a click on it); one that was waiting comes up next. */
function dismissCall() {
  if (!radioBox?.classList.contains('show')) return;
  radioBox.classList.remove('show');
  window.clearTimeout(radioTimer);
  window.clearInterval(typeTimer);
  sfx.babbleStop();
  radioTimer = window.setTimeout(nextCall, CUT_MS);   // once it has faded
}

function nextCall() {
  radioCutting = false;
  const call = radioQueue.shift();
  if (!call) { radioBusy = false; return; }
  radioBusy = true;
  playCall(call);
}

function playCall({ name, pitch, text, tone, opts }: RadioCall) {
  if (!radioBox) {
    radioBox = el('div', { class: 'crew-radio', role: 'status', ariaLive: 'polite', title: 'Click to close' } as any);
    radioBox.addEventListener('click', dismissCall);
    document.body.append(radioBox);
  }
  const box = radioBox;
  window.clearTimeout(radioTimer);
  window.clearInterval(typeTimer);
  const body = el('span', { class: 'cr-text' });
  box.className = `crew-radio${radioMute.popups ? '' : ' show'} tone-${tone}${opts.portrait ? ' has-face' : ''}`;
  box.style.setProperty('--speaker', opts.color ?? 'rgb(var(--cr))');
  const head = el('span', { class: 'cr-head' }, [
    el('span', { class: 'cr-dot' }),
    el('span', { class: 'cr-name', textContent: opts.portrait ? name : `RADIO · ${name}` }),
    ...(opts.to ? [el('span', { class: 'cr-to', textContent: `▸ ${opts.to}` })] : []),
  ]);
  const lines = el('span', { class: 'cr-body' }, [head, ...(opts.role ? [el('span', { class: 'cr-role', textContent: opts.role })] : []), body]);
  if (opts.portrait) {
    const face = el('span', { class: 'cr-face talking' });
    face.innerHTML = opts.portrait;
    box.replaceChildren(face, lines);
    window.setTimeout(() => face.classList.remove('talking'), Math.min(3.2, Math.max(0.8, text.length * 0.045)) * 1000);
  } else box.replaceChildren(lines);
  // garbled speech for about as long as the line takes to type out
  const talk = Math.min(3.2, Math.max(0.8, text.length * 0.045));
  if (!radioMute.audio) sfx.babble(talk, pitch * (tone === 'bad' ? 1.12 : 1));
  // type it out like a crackly transmission, in step with the voice
  const step = Math.max(1, Math.round(text.length / ((talk * 1000) / 28)));
  let i = 0;
  typeTimer = window.setInterval(() => {
    i += step;
    body.textContent = `“${text.slice(0, i)}${i < text.length ? '' : '”'}`;
    if (i >= text.length) window.clearInterval(typeTimer);
  }, 28);
  // on screen long enough to read; a queued call follows right after
  const hold = Math.min(6500, 1800 + text.length * 55);
  radioTimer = window.setTimeout(() => {
    if (radioQueue.length) { nextCall(); return; }
    box.classList.remove('show');
    radioBusy = false;
  }, radioQueue.length ? Math.max(1400, hold - 1200) : hold);
}

/* ---- wiring -------------------------------------------------------------------- */

/** While she strains way off level, somebody says so again this often. */
const ATTITUDE_MS = 18000;

export function initFeedback() {
  // the RADIO LOG's mute keys act at once, on the call in progress too
  bus.on((e) => {
    if (e.type !== 'radio-mute' || !e.value) return;
    if (e.source === 'audio') sfx.babbleStop();
    else radioBox?.classList.remove('show');
  });
  let strained = false;
  let lastAttitudeAt = -ATTITUDE_MS;
  const warnAttitude = () => {
    if (!strained || performance.now() - lastAttitudeAt < ATTITUDE_MS - 500) return;
    lastAttitudeAt = performance.now();
    radio('okafor', pickLine(LINES.attitude), 'bad');
  };
  window.setInterval(warnAttitude, 1000);
  bus.on((e) => {
    if (e.type === 'fault-cleared') {
      const c = e.value as ClearedFault;
      stamp(c);
      const who = OWNER[c.name];
      // let the stamp land before the radio cuts in
      window.setTimeout(() => {
        if (c.mistakes === 0 && c.streak >= 3) radio('any', pickLine(LINES.streak, c.streak), 'good');
        else if (c.mistakes === 0) radio(who, pickLine(LINES.clean), 'good');
        else if (c.mistakes >= 2 || c.grade === 'C') radio(who, pickLine(LINES.sloppy), 'bad');
        else if (Math.random() < 0.6) radio(who, pickLine(LINES.okay), 'info');
      }, 700);
    }
    if (e.type === 'fault-escalated' && Number(e.value) >= 3) {
      const now = performance.now();
      if (now - lastCriticalAt > 8000) {
        lastCriticalAt = now;
        radio(OWNER[e.source as Pattern] ?? 'any', pickLine(LINES.critical), 'bad');
      }
    }
    if (e.type === 'horizon-strain') { strained = Boolean(e.value); warnAttitude(); }
    if (e.type === 'streak-broken' && Number(e.value) >= 2) {
      radio('any', pickLine(LINES.streakLost), 'warn');
    }
  });
}
