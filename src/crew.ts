/**
 * The crew: three people aboard the ATLAS-VII with you, each running a
 * station (flight deck, command deck, sensor bay).
 *
 *  - Each has a station (its condition), how rested they are, a trust level
 *    and one request at a time (send credits, repair their station, or fly
 *    your next watch a certain way). Fulfilling it raises trust; letting it
 *    expire lowers it.
 *  - A bad shift of yours knocks their stations about too.
 *  - Crew watches tire the one on duty; tired crew slip more.
 *  - Trusted crew help on shift: Okafor banks clear of a hull hit, Holt reads
 *    you the margin note when you slip, Ríos calls a critical's manual entry.
 *  - They talk: after each shift, about how you did and what you did before,
 *    and now and then they bicker. Cold crew are curt and do not help; a crew
 *    member at rock bottom leaves the ship at the next port (and comes back,
 *    grudgingly, one port later).
 *  - Crew watches: while you are off shift a crew member stands the watch.
 *    Faults still break out and they deal with them in their own style,
 *    leaving marks, notes, hull changes and sometimes a half-done fault for
 *    you. A handover note sums it up when your shift starts. Their watches
 *    never move the ship (NAV counts only your shifts).
 *
 * State lives in its own localStorage key.
 */
import { bus, cabinPower, el } from './utils';
import { sfx } from './sfx';
import { portraitSvg } from './crew-portraits';
import { crewRadio } from './feedback';
import { chapters } from './guidebook-content';
import { isUnlocked } from './ranks';
import { CATALOG, canBreakOut, hull, info, isInPort, isSafeMode, isShiftRunning, queueOpeningFault, service, setDamageFilter, stats, wallet, type ClearedFault, type FaultInfo } from './shift';
import { controls } from './widgets';
import type { Pattern } from './faults';

/* ---- the roster ------------------------------------------------------------ */
export type CrewId = 'okafor' | 'holt' | 'rios';
export interface CrewInfo {
  id: CrewId;
  name: string;          // full, for cards
  call: string;          // on the radio and the CREW board
  initials: string;
  role: string;
  station: string;       // where they work aboard
  voice: number;         // radio pitch, Hz
  color: string;
  blurb: string;
  watchStyle: string;
  helps: string;
}
export const CREW: CrewInfo[] = [
  { id: 'okafor', name: 'Operator Imani Okafor', call: 'OPR. OKAFOR', initials: 'IO', role: 'Pilot', station: 'FLIGHT DECK', voice: 210, color: '#e0703a',
    blurb: 'Cocky and fast. Flies the ATLAS-VII like a racing skiff.', watchStyle: 'On watch: clears faults fast, but slips now and then (more when tired).', helps: 'Trusted: banks the ship clear of the first critical hit of a shift.' },
  { id: 'holt', name: 'Captain Bram Holt', call: 'CAPT. HOLT', initials: 'BH', role: 'Shipmaster', station: 'COMMAND DECK', voice: 112, color: '#c9a23f',
    blurb: 'Gruff and practical. Runs the old ship on discipline, spit and spare parts.', watchStyle: 'On watch: slow and steady, patches things, spends parts.', helps: 'Trusted: talks you through it when you slip.' },
  { id: 'rios', name: 'Chief Sefa Ríos', call: 'CHIEF RÍOS', initials: 'SR', role: 'Scientist', station: 'SENSOR BAY', voice: 175, color: '#5fb7c9',
    blurb: 'Curious and nervous. Happiest with her instruments.', watchStyle: 'On watch: careful with cautions, freezes on criticals, logs survey data.', helps: 'Trusted: names a critical and its first step the moment it hits.' },
];
export const crewInfo = (id: CrewId) => CREW.find((c) => c.id === id)!;

/* ---- state ----------------------------------------------------------------- */
export type RequestKind = 'credits' | 'repair' | 'clean' | 'memory' | 'quiet';
export interface Request { kind: RequestKind; text: string; cost?: number; issuedAt: number; expires: number }
export interface CrewState {
  trust: number;            // 0..100
  condition: number;        // their station, %
  rest: number;             // 0..100: crew watches tire them
  request: Request | null;
  away: boolean;            // left the ship
  asleep?: boolean;         // in their bunk: silent and out of reach, rest coming back
  awayAt?: string;          // the port they left at
  memory?: string;          // a fault you cleared clean while they watched (for chatter)
  embarrassed?: boolean;    // had a bad watch, owes an apology
}
export interface WatchEvent { at: number; who: CrewId; fault: Pattern; text: string; tone: 'good' | 'warn' | 'bad' | 'info'; hull?: number; credits?: number; handover?: boolean; repair?: boolean }
export interface Mark { tile: string; kind: 'scorch' | 'coffee'; x: number; y: number; r: number }
export interface Note { id: number; who: CrewId; text: string; tile: string; tilt: number }
interface Store {
  crew: Record<CrewId, CrewState>;
  watch: { who: CrewId; events: WatchEvent[]; elapsed: number };   // elapsed: off-shift ms on this watch
  leftover: { fault: Pattern; who: CrewId } | null;
  marks: Mark[];
  notes: Note[];
  nextNote: number;
  shiftsSeen: number;
}

const KEY = 'atlas-vii:crew:v1';
const fresh = (): Store => ({
  crew: {
    okafor: { trust: 45, condition: 86, rest: 70, request: null, away: false },
    holt: { trust: 40, condition: 72, rest: 80, request: null, away: false },
    rios: { trust: 50, condition: 94, rest: 75, request: null, away: false },
  },
  watch: { who: 'okafor', events: [], elapsed: 0 },
  leftover: null, marks: [], notes: [], nextNote: 1, shiftsSeen: stats.shiftsWorked(),
});
const store: Store = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.crew) {
      // saves from when the crew flew escort ships: ship hull → station condition, fuel → rest
      for (const k of Object.keys(s.crew)) {
        const c = s.crew[k];
        if (c.condition == null) c.condition = c.hull ?? 80;
        if (c.rest == null) c.rest = 75;
        delete c.hull; delete c.fuel;
      }
      if (s.watch && s.watch.elapsed == null) s.watch.elapsed = 0;
      // a leftover fault since removed from the game (FUEL MISMATCH)
      if (s.leftover && !info(s.leftover.fault)) s.leftover = null;
      return { ...fresh(), ...s };
    }
  } catch { /* fall through */ }
  return fresh();
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage blocked */ } };
const changed = () => { save(); bus.emit({ type: 'crew', source: 'crew' }); };

export const crew = {
  state: (id: CrewId): Readonly<CrewState> => store.crew[id],
  watch: () => store.watch,
  leftover: () => store.leftover,
  present: () => CREW.filter((c) => !store.crew[c.id].away),
  /** Aboard and awake: the ones who talk, help and stand watches. */
  awake: () => CREW.filter((c) => !store.crew[c.id].away && !store.crew[c.id].asleep),
  shiftsSeen: () => store.shiftsSeen,
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function trustLabel(t: number): { label: string; tone: 'good' | 'info' | 'warn' | 'bad' } {
  if (t >= 60) return { label: 'TRUSTED', tone: 'good' };
  if (t >= 40) return { label: 'FRIENDLY', tone: 'info' };
  if (t >= 20) return { label: 'WARY', tone: 'warn' };
  return { label: 'COLD', tone: 'bad' };
}
const trusted = (id: CrewId) => !store.crew[id].away && !store.crew[id].asleep && store.crew[id].trust >= 60;
const cold = (id: CrewId) => store.crew[id].trust < 20;

function addTrust(id: CrewId, n: number) {
  store.crew[id].trust = clamp(store.crew[id].trust + n, 0, 100);
}

/**
 * The crew's opinion of how hard you push for the Directorate (campaign.ts):
 * trust moves for each officer named, and those with a line say it, one after
 * another. Officers who left the ship are not asked.
 */
export function crewOpinion(changes: Partial<Record<CrewId, number>>, lines: Partial<Record<CrewId, string>> = {}, delay = 2500) {
  let k = 0;
  for (const c of CREW) {
    const n = changes[c.id];
    const st = store.crew[c.id];
    if (n == null || st.away) continue;
    addTrust(c.id, n);
    const line = lines[c.id];
    if (line) say(c.id, cold(c.id) && n >= 0 ? pick(COLD_LINES[c.id]) : line, n > 0 ? 'good' : n < 0 ? 'warn' : 'info', delay + k++ * 4200);
  }
  changed();
}

/** A radio line from a crew member, with their face (used by feedback.ts for the after-fix chatter). */
export function crewSay(id: CrewId, text: string, tone: 'good' | 'warn' | 'bad' | 'info', delay = 0) { say(id, text, tone, delay); }

function say(id: CrewId, text: string, tone: 'good' | 'warn' | 'bad' | 'info', delay = 0) {
  if (store.crew[id].asleep) return;   // asleep: no radio
  const c = crewInfo(id);
  window.setTimeout(() => crewRadio(c.call, c.voice, text, tone, { portrait: portraitSvg(id, 'cr-portrait', true), color: c.color, role: `${c.role.toUpperCase()} · ${c.station}`, channel: 'crew' }), delay);
}

/* ---- requests -------------------------------------------------------------- */
const REQUESTS: Record<CrewId, (s: CrewState) => Omit<Request, 'issuedAt' | 'expires'>> = {
  okafor: (s) => {
    if (s.condition < 65) return { kind: 'repair', text: 'The flight deck panels cracked on that last strike. Weld them up for me? I will owe you one.' };
    if (Math.random() < 0.5) { const cost = Math.round(rand(30, 55)); return { kind: 'credits', cost, text: `The helm gyro is shot. A new one is ${'$'}${cost}. Spot me?` }; }
    return { kind: 'clean', text: 'Fly your next watch clean. Not one slip. Show me how it is done.' };
  },
  holt: (s) => {
    if (s.condition < 65) return { kind: 'repair', text: 'The command deck is leaking steam from places it should not. Lend a hand with the welder.' };
    if (Math.random() < 0.55) { const cost = Math.round(rand(40, 75)); return { kind: 'credits', cost, text: `Need spare parts for the tow winch. ${'$'}${cost} covers it.` }; }
    return { kind: 'memory', text: 'Clear one fault next watch without the book. A real operator knows it by heart.' };
  },
  rios: (s) => {
    if (s.condition < 65) return { kind: 'repair', text: 'There is a crack in the sensor bay housing. Could you help me seal it? Please?' };
    if (Math.random() < 0.5) return { kind: 'quiet', text: 'My readings need a quiet watch. Keep hull damage under 5% next shift?' };
    const cost = Math.round(rand(25, 45));
    return { kind: 'credits', cost, text: `A survey probe would help so much. ${'$'}${cost}?` };
  },
};
const THANKS: Record<CrewId, string[]> = {
  okafor: ['You are a lifesaver. Literally. Drinks on me at Kestrel.', 'Ha! Knew I could count on you.', 'Now we are talking. The helm says thanks.'],
  holt: ['Good. That will hold.', 'Appreciated. Do not make a habit of spoiling me.', 'Right. That is one less thing broken.'],
  rios: ['Oh, thank you! That really helps.', 'Wonderful. I will put your name in the survey notes.', 'Thank you. Truly.'],
};
const EXPIRED: Record<CrewId, string> = {
  okafor: 'Forget it. I sorted it myself. Thanks for nothing.',
  holt: 'Never mind. I will manage. As usual.',
  rios: 'It is fine. I suppose you were busy.',
};

function issueRequests() {
  for (const c of CREW) {
    const s = store.crew[c.id];
    if (s.away || s.asleep || s.request) continue;
    s.request = { ...REQUESTS[c.id](s), issuedAt: store.shiftsSeen, expires: store.shiftsSeen + 3 };
  }
}

function fulfil(id: CrewId) {
  const s = store.crew[id];
  if (!s.request) return;
  addTrust(id, s.request.kind === 'credits' ? 12 : 15);
  if (s.request.kind === 'credits') s.condition = clamp(s.condition + 10, 0, 100);
  s.request = null;
  say(id, pick(THANKS[id]), 'good');
  changed();
}

/** Pay a credits request from the wallet. */
export function payRequest(id: CrewId): boolean {
  const r = store.crew[id].request;
  if (!r || r.kind !== 'credits' || !r.cost) return false;
  if (!wallet.spend(r.cost, `crew:${id}`)) return false;
  fulfil(id);
  return true;
}

/** Repairs done on a crew member's station from the REPAIRS drawer. */
export function repairStation(id: CrewId, amount: number): number {
  const s = store.crew[id];
  const before = s.condition;
  s.condition = clamp(s.condition + amount, 0, 100);
  addTrust(id, 2);
  if (s.request?.kind === 'repair' && s.condition >= 80) fulfil(id);
  else changed();
  return s.condition - before;
}

/* ---- your shifts: damage to them, objectives, chatter ------------------------ */
let memoryThisShift = false;
let cleanFaults: string[] = [];
let okaforTookHit = false;
let holtTalked = false;
let riosCalled = false;

const AFTER: Record<CrewId, { clean: string[]; okay: string[]; sloppy: string[]; failed: string[]; memory: string[] }> = {
  okafor: {
    clean: ['Not bad, hotshot. Not bad at all.', 'Clean watch. I might have to start trying.'],
    okay: ['Got through it. I would have done it faster.', 'Fine. Bit slow on the switches, though.'],
    sloppy: ['Ouch. I felt that one up on the flight deck.', 'You fly like I do on a bad day. That is not a compliment.'],
    failed: ['Hull breach? On YOUR watch? I am never letting you forget this.'],
    memory: ['Last time you nailed that {fault} without blinking. Do it again.'],
  },
  holt: {
    clean: ['Tidy work. The plating thanks you.', 'That is how a watch should go.'],
    okay: ['It held. Mostly.', 'Could be worse. Could be better.'],
    sloppy: ['I will be welding your mistakes all night.', 'Read the procedure. Then read it again.'],
    failed: ['I have seen hulls like that in the scrapyard. Get some rest.'],
    memory: ['Remember the {fault}? You did it right that time. Same again.'],
  },
  rios: {
    clean: ['That was beautiful. My instruments barely twitched.', 'So calm. Thank you for that.'],
    okay: ['We made it. That is what matters, right?', 'A bit bumpy, but my readings survived.'],
    sloppy: ['My readings are all over the place. Was that… intentional?', 'Please be careful. The sensor bay is not built for this.'],
    failed: ['That was terrifying. Are you all right?'],
    memory: ['You cleared that {fault} perfectly last time. I wrote it down.'],
  },
};
const COLD_LINES: Record<CrewId, string[]> = {
  okafor: ['Whatever.', 'Mm.', 'You done?'],
  holt: ['Noted.', 'Hm.', 'Right.'],
  rios: ['Okay.', 'I see.', '…fine.'],
};
const BICKER: [CrewId, string, CrewId, string][] = [
  ['okafor', 'Captain, your pipe smoke is drifting onto the flight deck again.', 'holt', 'And who keeps redlining my engines, Okafor?'],
  ['holt', 'Ríos, stop pinging the command deck with your scanner.', 'rios', 'It is calibration, Captain. It does not hurt.'],
  ['rios', 'Imani, could you fly a little less… dramatically?', 'okafor', 'Dramatic is my cruising speed, Chief.'],
  ['okafor', 'Bet I could clear a hull strike faster than the operator.', 'holt', 'Bet you would strip every bolt on the way.'],
  ['holt', 'Who keeps leaving coffee rings on the console?', 'okafor', 'No idea. Ask the chief.'],
];

function onShiftEnded() {
  clearHelp();
  const s = stats.shifts()[0];
  if (!s) return;
  store.shiftsSeen = s.shiftNo;
  const clean = s.total > 0 && s.mistakes === 0 && s.resolved === s.total;
  const quiet = !s.failed && s.damage < 5;

  // their stations take some of the beating; they got some rest while you stood the watch
  for (const c of CREW) {
    const st = store.crew[c.id];
    if (st.away) continue;
    const hit = s.failed ? rand(10, 18) : s.damage * rand(0.15, 0.5);
    st.condition = clamp(st.condition - hit, 20, 100);
    st.rest = clamp(st.rest + 15, 0, 100);
  }

  // objectives and expiries
  for (const c of CREW) {
    const st = store.crew[c.id];
    const r = st.request;
    if (!r || st.away || st.asleep) continue;   // asleep: the clock on it waits
    const met = (r.kind === 'clean' && clean) || (r.kind === 'memory' && memoryThisShift) || (r.kind === 'quiet' && quiet);
    if (met) fulfil(c.id);
    else if (store.shiftsSeen >= r.expires) {
      st.request = null;
      addTrust(c.id, -10);
      say(c.id, EXPIRED[c.id], 'warn', 9000);
    }
  }
  // remember a clean fix for later chatter
  if (cleanFaults.length) for (const c of CREW) store.crew[c.id].memory = pick(cleanFaults);

  // after-shift chatter (after the report has had a moment)
  const present = crew.awake();
  if (present.length) {
    const who = pick(present);
    const lines = AFTER[who.id];
    const st = store.crew[who.id];
    let text = cold(who.id) ? pick(COLD_LINES[who.id]) : s.failed ? pick(lines.failed) : clean ? pick(lines.clean) : s.mistakes >= 3 || s.damage >= 15 ? pick(lines.sloppy) : pick(lines.okay);
    if (!cold(who.id) && st.memory && !s.failed && Math.random() < 0.35) text = pick(lines.memory).replace('{fault}', st.memory);
    say(who.id, text, s.failed ? 'bad' : clean ? 'good' : 'info', 3500);
    // and now and then two of them bicker (speech bubbles on the CREW board)
    const b = BICKER.filter(([a, , c]) => !store.crew[a].away && !store.crew[c].away && !store.crew[a].asleep && !store.crew[c].asleep && !cold(a) && !cold(c));
    if (b.length && Math.random() < 0.35) {
      const [a, la, c, lc] = pick(b);
      bubble(a, la, 6000);
      bubble(c, lc, 9000);
    }
  }

  // the next crew member in line takes a fresh watch
  store.watch = { who: nextInLine(store.watch.who), events: [], elapsed: 0 };
  calm();
  store.marks = [];          // you tidied up on your watch
  issueRequests();
  memoryThisShift = false;
  cleanFaults = [];
  changed();
  renderMarks();
}

/* ---- asking for help --------------------------------------------------------- */
/*
 * On shift you can ask any awake officer for help, as often as they have the rest for
 * (each ask of the same officer that shift tires them more), to patch
 * the hull: they go off
 * for a while (longer when tired) and come back with a few points of
 * integrity. Off shift you can send any officer not on watch to repair a part
 * of the ship (the hull or a station): it uses a part ($12), takes longer and
 * restores less than doing the job yourself. Either way it tires them, and
 * cold or exhausted crew say no (asking again later is fine).
 * A shift's help still under way when it ends is lost; an off-shift job still
 * under way when your shift starts is called off and its part refunded.
 */
export type HelpTarget = 'hull' | CrewId;
interface Help { t0: number; dur: number; amount: number; timer: number; done: number | null; target: HelpTarget; onShift: boolean; cost: number }
const helps = new Map<CrewId, Help>();
export const HELP_COST = 12;
const HELP_LINES: Record<CrewId, { yes: string; done: string; no: string; tired: string; busy: string }> = {
  okafor: { yes: 'On it. Grabbing the patch kit.', done: 'Done. You are welcome.', no: 'Fix it yourself, hotshot.', tired: 'I can barely keep my eyes open. Not now.', busy: 'Kind of flying the ship right now.' },
  holt: { yes: 'Right. Give me a minute with the welder.', done: 'That will hold. Mind you do not crack it again.', no: 'You made the mess. You clean it.', tired: 'I am running on fumes. Ask me later.', busy: 'I have the console. One job at a time.' },
  rios: { yes: 'Of course! I will see what I can do.', done: 'All done. It should be a little better now.', no: 'I… would rather not, sorry.', tired: 'I am so tired I would make it worse. Sorry.', busy: 'I am on watch, sorry. After my turn?' },
};
export const helpTargetName = (t: HelpTarget) => (t === 'hull' ? 'HULL' : crewInfo(t).station);
const partOf = (t: HelpTarget) => (t === 'hull' ? hull.get() : store.crew[t].condition);

/** A crew member's current (or, on shift, finished) help job: null if none. */
export function crewHelp(id: CrewId): { working: boolean; left: number; total: number; got: number; target: HelpTarget; onShift: boolean } | null {
  const h = helps.get(id);
  if (!h) return null;
  const base = { total: h.dur, target: h.target, onShift: h.onShift };
  if (h.done != null) return { ...base, working: false, left: 0, got: h.done };
  return { ...base, working: true, left: Math.max(0, h.t0 + h.dur - performance.now()), got: 0 };
}

/** On shift: how many times each officer has patched the hull this shift, and what the last patch got. */
const shiftHelps = new Map<CrewId, { times: number; last: number }>();
export const shiftHelpsBy = (id: CrewId) => shiftHelps.get(id) ?? { times: 0, last: 0 };
/** Rest a hull patch on shift costs: more each time you ask the same officer. */
export const shiftHelpRest = (id: CrewId) => 12 + 6 * shiftHelpsBy(id).times;

/** Parts an officer can be sent to repair off shift (not at 100 %). */
export function helpTargets(): HelpTarget[] {
  return (['hull', ...CREW.filter((c) => !store.crew[c.id].away).map((c) => c.id)] as HelpTarget[]).filter((t) => partOf(t) < 99.95);
}

/** Ask a crew member for help: on shift they patch the hull, off shift they repair `target`. */
export function askForHelp(id: CrewId, target: HelpTarget = 'hull'): boolean {
  const st = store.crew[id];
  const onShift = isShiftRunning();
  const prev = helps.get(id);
  if (st.away || st.asleep || prev?.done === null) return false;  // gone, asleep, or still on a job
  if (!onShift && store.watch.who === id) { say(id, HELP_LINES[id].busy, 'info'); return false; }
  if (cold(id)) { say(id, HELP_LINES[id].no, 'bad'); return false; }
  if (st.rest < (onShift ? Math.max(15, shiftHelpRest(id)) : 15)) { say(id, HELP_LINES[id].tired, 'warn'); return false; }
  if (onShift) target = 'hull';
  if (partOf(target) >= 99.95) return false;
  let cost = 0;
  if (!onShift) {
    if (!wallet.spend(HELP_COST, 'crew-repair')) return false;
    cost = HELP_COST;
  }
  // on shift: ~20–33 s for ~3–6 % hull; off shift: ~40–60 s for ~2–3.5 % hull or ~6–10 % of a station
  const dur = onShift ? 20000 + (100 - st.rest) * 150 : 40000 + (100 - st.rest) * 200;
  const skill = st.rest / 100 + st.trust / 200;                     // 0 … 1.5
  const amount = onShift ? 2.5 + st.rest / 40 + st.trust / 100 : target === 'hull' ? 2 + skill : 6 + skill * 2.7;
  st.rest = clamp(st.rest - (onShift ? shiftHelpRest(id) : 10), 0, 100);
  const h: Help = { t0: performance.now(), dur, amount, done: null, timer: 0, target, onShift, cost };
  h.timer = window.setTimeout(() => finishHelp(id, h), dur);
  helps.set(id, h);
  sfx.tick();
  say(id, target === 'hull' || target === id ? HELP_LINES[id].yes : `${HELP_LINES[id].yes} Heading to the ${helpTargetName(target).toLowerCase()}.`, 'info');
  changed();
  return true;
}

function finishHelp(id: CrewId, h: Help) {
  let got: number;
  if (h.target === 'hull') got = h.onShift ? hull.patch(h.amount) : hull.repair(h.amount, 'crew');
  else {
    const s = store.crew[h.target];
    const before = s.condition;
    s.condition = clamp(s.condition + h.amount, 0, 100);
    got = s.condition - before;
    if (h.target !== id) addTrust(h.target, 2);                    // a colleague fixed up your station
  }
  h.done = Math.round(got * 10) / 10;
  if (h.done > 0) say(id, `${HELP_LINES[id].done} (+${h.done.toFixed(1)}% ${helpTargetName(h.target).toLowerCase()})`, 'good');
  if (h.onShift) { const r = shiftHelpsBy(id); shiftHelps.set(id, { times: r.times + 1, last: h.done }); }
  helps.delete(id);                                                  // free for the next job
  changed();
}

/** Shift over: forget its help. Shift starting: call off the off-shift jobs (parts refunded). */
function clearHelp() {
  for (const h of helps.values()) {
    window.clearTimeout(h.timer);
    if (h.done === null && h.cost) wallet.add(h.cost, 'crew-repair');
  }
  helps.clear();
  shiftHelps.clear();
}

/* ---- sleep ---------------------------------------------------------------------- */
/*
 * Send an officer to their bunk to get their rest back (about 4 minutes from
 * empty to full, on shift or off). Asleep they are out of reach: no radio, no
 * requests, no help, no watches. They wake on their own when fully rested;
 * waking them early costs trust. Someone has to stay up for the watch.
 */
const REST_PER_SEC = 0.4;
const WAKE_TRUST = 8;
const SLEEP_LINES: Record<CrewId, { night: string; up: string; woken: string }> = {
  okafor: { night: 'Finally. Wake me if we hit anything interesting.', up: 'Rise and shine! Back in the game.', woken: 'Seriously? I was dreaming about a beach.' },
  holt: { night: 'About time. Do not touch my chair.', up: 'Right. Slept like a rock. Back to work.', woken: 'This had better be important.' },
  rios: { night: 'Thank you. Good night, everyone.', up: 'Good morning! I feel so much better.', woken: 'Oh! I… yes, I am up. I am up.' },
};

/** Why an officer cannot be sent to bed right now, or null if they can. */
export function sleepBlock(id: CrewId): string | null {
  const st = store.crew[id];
  if (st.away) return 'Not aboard.';
  if (st.asleep) return 'Already asleep.';
  if (helps.get(id)?.done === null) return 'Busy with a repair.';
  if (crew.awake().length <= 1) return 'Someone has to stay up for the watch.';
  return null;
}

export function sendToSleep(id: CrewId): boolean {
  if (sleepBlock(id)) return false;
  say(id, SLEEP_LINES[id].night, 'info');
  const onWatch = store.watch.who === id;
  store.crew[id].asleep = true;            // set before the handover, so the watch skips them
  if (onWatch) rotateWatch();
  changed();
  return true;
}

/** Wake an officer early: they are not pleased. */
export function wakeUp(id: CrewId): boolean {
  const st = store.crew[id];
  if (!st.asleep) return false;
  st.asleep = false;
  addTrust(id, -WAKE_TRUST);
  say(id, SLEEP_LINES[id].woken, 'warn');
  changed();
  return true;
}

let lastRest = 0;
window.setInterval(() => {
  const now = performance.now();
  const dt = lastRest ? (now - lastRest) / 1000 : 0;
  lastRest = now;
  let dirty = false;
  for (const c of CREW) {
    const st = store.crew[c.id];
    if (!st.asleep || st.away) continue;
    const before = st.rest;
    st.rest = clamp(st.rest + REST_PER_SEC * dt, 0, 100);
    if (st.rest >= 100) {
      st.asleep = false;
      say(c.id, SLEEP_LINES[c.id].up, 'good');
      dirty = true;
    } else if (Math.floor(st.rest / 5) !== Math.floor(before / 5)) dirty = true;   // refresh the bars now and then
  }
  if (dirty) changed();
}, 1000);

function onShiftStarted() {
  clearHelp();
  okaforTookHit = false;
  holtTalked = false;
  riosCalled = false;
  memoryThisShift = false;
  cleanFaults = [];
  // you take the console mid-situation: whatever they were working on is yours now
  if (activity.kind === 'situation' && !store.leftover) {
    store.leftover = { fault: activity.fault.name, who: store.watch.who };
    logEvent({ at: Date.now(), who: store.watch.who, fault: activity.fault.name, text: `handed you ${activity.fault.label} mid-fix`, tone: 'warn' });
  }
  workGlow?.remove(); workGlow = null;
  calm();
  // a fault left over from before the clearances changed may be above your rank now
  if (store.leftover && !isUnlocked(store.leftover.fault, service.xp())) store.leftover = null;
  if (store.leftover) queueOpeningFault(store.leftover.fault);
  if (store.watch.events.length) showHandover();
  // someone who had a bad watch owns up
  const sorry = CREW.find((c) => store.crew[c.id].embarrassed && !store.crew[c.id].away && !store.crew[c.id].asleep);
  if (sorry) {
    store.crew[sorry.id].embarrassed = false;
    const lines: Record<CrewId, string> = {
      okafor: 'Uh, about the console. That scorch mark was there before. Probably.',
      holt: 'Left you a bit of a mess. My fault. Will not happen again.',
      rios: 'I am so sorry about last watch. I froze. You will see.',
    };
    say(sorry.id, lines[sorry.id], 'warn', 5000);
  }
  save();
}

/* ---- help on shift (trusted crew) ------------------------------------------ */
const plain = (s: string) => s.replace(/\[([^\]]+)\]/g, '$1').replace(/\{([^}]+)\}/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/%code%/g, 'the shift code').replace(/%coolant%/g, 'the coolant loop');
const entryFor = (f: FaultInfo) => chapters.flatMap((c) => c.entries ?? []).find((e) => e.code === f.code);

setDamageFilter((amount, reason, fault) => {
  if (reason !== 'mistake' || !fault || fault.severity !== 'critical' || okaforTookHit || !trusted('okafor')) return amount;
  okaforTookHit = true;
  store.crew.okafor.condition = clamp(store.crew.okafor.condition - 6, 20, 100);
  changed();
  say('okafor', 'Hold on! Banked us clear of that one. You owe me.', 'good');
  return 0;
});

bus.on((e) => {
  if (e.type === 'shift' && e.value === 'started') onShiftStarted();
  if (e.type === 'shift' && e.value === 'ended') onShiftEnded();
  if (!isShiftRunning()) return;
  if (e.type === 'fault-escalated' && !holtTalked && trusted('holt')) {
    const f = info(e.source as Pattern);
    const entry = f && entryFor(f);
    if (entry?.note) { holtTalked = true; say('holt', `Easy. ${plain(entry.note)}`, 'info', 600); }
  }
  if (e.type === 'fault-started' && !riosCalled && trusted('rios')) {
    const f = info(e.source as Pattern);
    const entry = f && entryFor(f);
    if (f?.severity === 'critical' && entry?.steps?.length) { riosCalled = true; say('rios', `That is ${f.label}, manual ${f.code}! First: ${plain(entry.steps[0])}`, 'warn', 400); }
  }
  if (e.type === 'fault-cleared') {
    const c = e.value as ClearedFault;
    if (c.mode !== 'shift') return;
    if (c.memory) memoryThisShift = true;
    if (c.mistakes === 0) cleanFaults.push(info(c.name).label);
    // covering for a crew member: finishing the fault they left you
    if (store.leftover && store.leftover.fault === c.name) {
      const who = store.leftover.who;
      store.leftover = null;
      addTrust(who, 10);
      say(who, who === 'rios' ? 'You finished it. Thank you, I owe you.' : 'Thanks for cleaning that up.', 'good', 2200);
      changed();
    }
  }
});

/* ---- neglect: leaving and coming back at ports -------------------------------- */
bus.on((e) => {
  if (e.type !== 'nav-arrival') return;
  const port = (e.value as { name: string }).name;
  for (const c of CREW) {
    const st = store.crew[c.id];
    if (st.away) {
      st.away = false; st.awayAt = undefined; st.trust = 25; st.rest = 100;
      say(c.id, `Back aboard at ${port}. Do not make me regret it.`, 'info', 6000);
    } else if (st.trust <= 5) {
      st.away = true; st.awayAt = port; st.request = null;
      say(c.id, `I am staying at ${port}. Find yourself another ${c.role.toLowerCase()}.`, 'bad', 6000);
    }
  }
  changed();
});

/* ---- crew watches (off shift) ---------------------------------------------- */
/* One crew member at a time has the console, for WATCH_MS of off-shift time,
   then hands over to the next in line (Okafor → Holt → Ríos → …). A watch is
   a run of calm spells, situations (a fault they work on for a while, in
   their own style) and repairs. All of it is live: crew.activity() says what
   is going on right now, and the CREW board shows it. */
export const WATCH_MS = 5 * 60 * 1000;
const FAULT_TILE: Record<Pattern, string> = {
  sawtooth: 'THROTTLES', flatline: 'BAND SELECT', spikes: 'SUBSYSTEMS', oscillation: 'TUNING', drift: 'MASTER',
  overheat: 'GAUGES', radiation: 'SUBSYSTEMS', collision: 'RADAR', carrier: 'SIGNAL', gravity: 'PLANETARY VIEW',
};
const NOTES: Record<CrewId, string[]> = {
  okafor: ['sorry about the scorch. it was like that. — I.O.', 'RCS felt sticky so I fixed it. you are welcome — I.O.', 'cleared 3 in 2 min. beat that — I.O.'],
  holt: ['fixed the drift. do not touch AUX — B.H.', 'MIX lever is stiff. needs grease — B.H.', 'spare fuse in the drawer. do not lose it — B.H.'],
  rios: ['left the {fault} for you, sorry!! — S.R.', 'beautiful aurora at 0300. you missed it — S.R.', 'readings logged. thank you for the quiet — S.R.'],
};
/** How long each of them takes over a fault (s). */
const WORK_S: Record<CrewId, [number, number]> = { okafor: [12, 25], holt: [50, 90], rios: [30, 60] };

export type Activity =
  | { kind: 'calm'; left: number; total: number }
  | { kind: 'situation'; fault: FaultInfo; left: number; total: number; freeze: boolean; cheers: number }
  | { kind: 'repair'; left: number; total: number };
let activity: Activity = { kind: 'calm', left: 20000, total: 20000 };
let workGlow: HTMLElement | null = null;

/* ---- dialogue: what the others say to whoever has the console --------------- */
const NICK: Record<CrewId, string> = { okafor: 'Okafor', holt: 'Captain', rios: 'Chief' };
const TALK: Record<'start' | 'slip' | 'clean' | 'freeze' | 'reply' | 'handover' | 'takeover', Record<CrewId, string[]>> = {
  start: {
    okafor: ['{name}, that is a {fault}. Move it!', 'Want me to take it, {name}?', 'Faster, {name}, faster!'],
    holt: ['Easy on the panel, {name}.', 'Mind the {fault}, {name}. By the book.', 'Do not force anything, {name}.'],
    rios: ['Oh no, a {fault}… you have got this, {name}!', '{name}, the manual says {code}!', 'Careful, {name}, please.'],
  },
  slip: {
    okafor: ['Ha! Smooth, {name}.', 'Did you just flinch, {name}?'],
    holt: ['{name}! What did I just say?', 'That will leave a mark, {name}.'],
    rios: ['Are you okay, {name}?!', 'Oh dear. Oh dear, {name}.'],
  },
  clean: {
    okafor: ['Not bad, {name}. Not bad.', 'Fine, {name}. You can stay.'],
    holt: ['Tidy, {name}.', 'That will hold, {name}.'],
    rios: ['Well done, {name}!', 'Lovely work, {name}.'],
  },
  freeze: {
    okafor: ['Chief? Chief! You are frozen again.', 'Somebody poke the chief.'],
    holt: ['Leave it, Chief. The operator will sort it.', 'Breathe, Chief. Step away from it.'],
    rios: ['…'],
  },
  reply: {
    okafor: ['Relax, I got this.', 'Watch and learn.', 'Yeah, yeah.'],
    holt: ['I know what I am doing.', 'Hmph.', 'Quiet. Working.'],
    rios: ['I-I am trying!', 'Okay, okay, okay…', 'Please do not watch me.'],
  },
  handover: {
    okafor: ['Your watch, {name}. Try to keep up.', 'All yours, {name}. I warmed the seat.'],
    holt: ['Your watch, {name}. Do not touch AUX.', 'She is all yours, {name}. Gently.'],
    rios: ['Your watch, {name}. Everything is… mostly fine.', 'Over to you, {name}. Good luck!'],
  },
  takeover: {
    okafor: ['Finally. My turn.', 'Out of the seat, {name}.'],
    holt: ['Right. I have it.', 'Go get some sleep, {name}.'],
    rios: ['O-okay. I have the console.', 'Thank you, {name}. I have it.'],
  },
};
const line = (kind: keyof typeof TALK, who: CrewId, to: CrewId, f?: FaultInfo) =>
  pick(TALK[kind][who]).replace('{name}', NICK[to]).replace('{fault}', f?.label ?? 'fault').replace('{code}', f?.code ?? '');

/** Speech bubbles over the crew cards (crewboard.ts reads these). */
const bubbles = new Map<CrewId, { text: string; until: number }>();
export function crewBubbles(): ReadonlyMap<CrewId, { text: string; until: number }> {
  const now = performance.now();
  for (const [k, b] of bubbles) if (b.until < now) bubbles.delete(k);
  return bubbles;
}
function bubble(id: CrewId, text: string, delay = 0, ms = 4800, to?: CrewId) {
  window.setTimeout(() => {
    if (store.crew[id].away || store.crew[id].asleep) return;
    bubbles.set(id, { text, until: performance.now() + ms });
    bus.emit({ type: 'crew-bubble', source: id, value: text });
    // and over the ship's intercom, garbled voice and all, so it is heard on the main screen too
    const c = crewInfo(id);
    const listener = to ?? (id !== store.watch.who ? store.watch.who : undefined);
    crewRadio(c.call, c.voice, text, 'info', {
      portrait: portraitSvg(id, 'cr-portrait', true), color: c.color,
      to: listener ? crewInfo(listener).call : undefined,
      role: `${c.role.toUpperCase()} · ${c.station}`, channel: 'crew',
    });
  }, delay);
}
/** Someone other than the one on watch says something to them. */
function chime(kind: keyof typeof TALK, f?: FaultInfo, chance = 0.7) {
  const to = store.watch.who;
  const others = crew.awake().filter((c) => c.id !== to && !cold(c.id));
  if (!others.length || Math.random() > chance) return;
  const who = pick(others).id;
  bubble(who, line(kind, who, to, f), 300, undefined, to);
  if (kind !== 'freeze' && Math.random() < 0.4) bubble(to, pick(TALK.reply[to]), 2600, undefined, who);
}

const nextInLine = (from: CrewId): CrewId => {
  const order = CREW.map((c) => c.id);
  for (let k = 1; k <= order.length; k++) {
    const id = order[(order.indexOf(from) + k) % order.length];
    if (!store.crew[id].away && !store.crew[id].asleep) return id;
  }
  return from;
};

/** Hand the console to the next crew member. */
function rotateWatch() {
  const from = store.watch.who;
  const to = nextInLine(from);
  store.watch.who = to;
  store.watch.elapsed = 0;
  if (to !== from) {
    bubble(from, line('handover', from, to));
    bubble(to, line('takeover', to, from), 2600);
    store.watch.events.push({ at: Date.now(), who: to, fault: 'drift', text: `${crewInfo(to).call} took the watch from ${crewInfo(from).call}`, tone: 'info', handover: true });
  }
  changed();
}

let watchTimer: number | undefined;
let lastWatchTick = 0;
function watchTick() {
  const now = performance.now();
  const dt = lastWatchTick ? now - lastWatchTick : 0;
  lastWatchTick = now;
  const off = !isShiftRunning() && !cabinPower.on && document.visibilityState === 'visible';
  if (!off || !dt) return;
  if (store.crew[store.watch.who].away || store.crew[store.watch.who].asleep) rotateWatch();
  store.watch.elapsed = (store.watch.elapsed ?? 0) + dt;
  activity.left -= dt;
  if (activity.left > 0) {
    // a watch ends when its time is up, but never in the middle of a situation
    if (store.watch.elapsed >= WATCH_MS && activity.kind !== 'situation') { rotateWatch(); calm(); }
    return;
  }
  if (activity.kind === 'calm') startSituation();
  else if (activity.kind === 'situation') endSituation(activity.fault, activity.freeze, activity.total - Math.max(0, activity.left), activity.cheers);
  else endRepair();
  if (store.watch.elapsed >= WATCH_MS && activity.kind !== 'situation') { rotateWatch(); calm(); }
}

function calm() {
  const t = rand(18000, 38000);
  activity = { kind: 'calm', left: t, total: t };
}

// safe mode, or she has landed: whatever they were working on is called off
bus.on((e) => {
  const off = (e.type === 'safe-mode' && e.value) || (e.type === 'campaign' && e.source === 'docked');
  // ...and out of fuel, so is anything that needs the throttles
  const dead = e.type === 'campaign' && e.source === 'adrift' && activity.kind === 'situation' && !canBreakOut(activity.fault.name);
  if (!(off || dead) || activity.kind !== 'situation') return;
  workGlow?.remove(); workGlow = null;
  calm();
  bus.emit({ type: 'crew', source: 'activity' });
});

function startSituation() {
  if (isSafeMode() || isInPort()) { calm(); return; }
  const pool = CATALOG.filter((f) => isUnlocked(f.name, service.xp()) && canBreakOut(f.name));
  if (!pool.length) { calm(); return; }
  const f = pick(pool);
  const who = store.watch.who;
  const [a, b] = WORK_S[who];
  const tired = store.crew[who].rest < 35;
  const freeze = who === 'rios' && f.severity === 'critical' && !store.leftover && Math.random() < (tired ? 0.75 : 0.5);
  const t = rand(a, b) * 1000 * (freeze ? 0.5 : 1);
  activity = { kind: 'situation', fault: f, left: t, total: t, freeze, cheers: 0 };
  workGlow?.remove();
  workGlow = ghost(FAULT_TILE[f.name], who, `working on ${f.label}…`, 'warn', true);
  workGlow?.querySelector('.cg-label')?.append(cheerButton());
  chime('start', f);
  bus.emit({ type: 'crew', source: 'activity' });
}

function endSituation(f: FaultInfo, freeze: boolean, ms: number, cheers = 0) {
  workGlow?.remove(); workGlow = null;
  const tile = FAULT_TILE[f.name];
  const who = store.watch.who;
  const ev: WatchEvent = { at: Date.now(), who, fault: f.name, text: '', tone: 'good' };
  const me = store.crew[who];
  const tired = me.rest < 35;
  me.rest = clamp(me.rest - rand(3, 6), 5, 100);
  const took = `${Math.round(ms / 1000)} s`;

  if (who === 'okafor') {
    if (Math.random() < (tired ? 0.55 : 0.35) - 0.1 * cheers) {   // cheering steadies her
      ev.hull = -hull.wear(rand(0.6, 1.2), 15);
      ev.text = `slipped on ${f.label} · cleared in ${took}`;
      ev.tone = 'bad';
      addMark(tile, 'scorch');
      me.embarrassed = true;
      if (Math.random() < 0.5) { const v = Math.round(rand(60, 90)); controls.get('lever:RCS')?.(v); ev.text += ` · left RCS at ${v}`; }
    } else ev.text = `${f.label} cleared in ${took}`;
  } else if (who === 'holt') {
    ev.text = `${f.label} cleared in ${took}`;
    if (tired && !cheers && Math.random() < 0.3) {   // a cheer keeps him awake
      ev.hull = -hull.wear(rand(0.4, 0.8), 15);
      ev.text += ' · dozed off halfway';
      ev.tone = 'bad';
      addMark(tile, 'scorch');
      me.embarrassed = true;
    }
    if (Math.random() < 0.5 && wallet.spend(5, 'crew:holt')) { ev.credits = -5; ev.text += ' · used parts'; }
    if (Math.random() < 0.2) addMark(tile, 'coffee');
    if (ev.tone !== 'bad') ev.tone = 'info';
  } else if (freeze) {
    store.leftover = { fault: f.name, who: 'rios' };
    ev.text = `froze on ${f.label} · left it half-done for you`;
    ev.tone = 'warn';
    me.embarrassed = true;
    addNote('rios', NOTES.rios[0].replace('{fault}', f.label), tile);
  } else {
    ev.text = `${f.label} cleared in ${took}`;
    if (Math.random() < 0.3) { wallet.add(6, 'crew:rios'); ev.credits = 6; ev.text += ' · survey data sold'; }
  }
  if (cheers) ev.text += ` · cheered on ×${cheers}`;
  if (Math.random() < 0.25 && !freeze) addNote(who, pick(NOTES[who].slice(who === 'rios' ? 1 : 0)), tile);
  logEvent(ev);
  ghost(tile, who, ev.text + (ev.hull ? ` · ${ev.hull > 0 ? '+' : ''}${ev.hull.toFixed(1)}% hull` : ''), ev.tone);
  chime(freeze ? 'freeze' : ev.tone === 'bad' ? 'slip' : 'clean', f, freeze || ev.tone === 'bad' ? 0.9 : 0.45);

  // a battered hull, or Holt on duty: some repair work next
  if (hull.get() < 100 && (who === 'holt' ? Math.random() < 0.6 : hull.get() < 70 && Math.random() < 0.4)) {
    const t = rand(15000, 25000);
    activity = { kind: 'repair', left: t, total: t };
    workGlow = ghost('STATUS', who, 'patching a hull seam…', 'info', true);
  } else calm();
  changed();
}

function endRepair() {
  workGlow?.remove(); workGlow = null;
  const who = store.watch.who;
  const got = hull.repair(rand(0.6, 1.2), 'crew');
  if (got > 0) logEvent({ at: Date.now(), who, fault: 'spikes', text: 'patched a hull seam', tone: 'good', hull: got, repair: true });
  calm();
  changed();
}

function logEvent(ev: WatchEvent) {
  store.watch.events.push(ev);
  if (store.watch.events.length > 40) store.watch.events.shift();
}

/* ---- cheering the one at the console --------------------------------------- */
const MAX_CHEERS = 3;
const CHEER_REPLY: Record<CrewId, string[]> = {
  okafor: ['Ha! Now THAT is support.', 'Louder!', 'Watch this!'],
  holt: ['Hmph. Thanks.', 'Do not distract me. …Thanks.', 'Appreciated.'],
  rios: ['Oh! Thank you!', 'Okay, okay, I can do this!', 'That really helps!'],
};
const CHEER_ENOUGH: Record<CrewId, string> = {
  okafor: 'Okay, okay, I heard you!',
  holt: 'Enough. I need to concentrate.',
  rios: 'P-please, I need to focus now…',
};
let lastCheer = 0;
/**
 * Cheer on the crew member working a situation: it goes quicker, they are
 * steadier (fewer slips, Holt stays awake, Ríos may get unstuck) and they
 * like you a little more. Up to three cheers a situation count.
 */
export function cheer(): { ok: boolean; text: string } {
  if (activity.kind !== 'situation' || isShiftRunning()) return { ok: false, text: '' };
  const now = performance.now();
  if (now - lastCheer < 1200) return { ok: false, text: '' };
  lastCheer = now;
  const who = store.watch.who;
  const a = activity;
  sfx.cheer();
  if (a.cheers >= MAX_CHEERS) { bubble(who, CHEER_ENOUGH[who], 0, 3000); return { ok: false, text: `GO, ${NICK[who].toUpperCase()}!` }; }
  a.cheers++;
  // quicker: Holt most of all
  const cut = a.left * (who === 'holt' ? 0.22 : 0.15);
  a.left -= cut; a.total -= cut;
  // Ríos finds her nerve
  if (a.freeze && Math.random() < 0.45) { a.freeze = false; a.left += a.total; a.total *= 2; bubble(who, 'Wait… I know this one!', 1800); }
  addTrust(who, 1);
  store.crew[who].rest = clamp(store.crew[who].rest + 2, 0, 100);
  bubble(who, pick(CHEER_REPLY[who]), 250, 3200);
  changed();
  return { ok: true, text: `GO, ${NICK[who].toUpperCase()}!` };
}

/** A CHEER button: cheers on whoever is working a situation, with a little burst of confetti. */
export function cheerButton(cls = ''): HTMLButtonElement {
  const b = el('button', { type: 'button', class: `cheer-btn ${cls}`.trim(), textContent: '📣 CHEER' }) as HTMLButtonElement;
  b.title = 'Cheer them on: quicker, steadier, and they like you for it';
  // pointerdown, so a board that redraws mid-click never eats it
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = cheer();
    if (!r.text) return;
    const box = b.getBoundingClientRect();
    const pop = el('div', { class: `cheer-pop${r.ok ? '' : ' muted'}`, textContent: r.text });
    pop.style.left = `${box.left + box.width / 2}px`;
    pop.style.top = `${box.top}px`;
    if (r.ok) for (let i = 0; i < 10; i++) {
      const bit = el('i', { class: 'cheer-bit' });
      bit.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 120)}px`);
      bit.style.setProperty('--dy', `${Math.round(-30 - Math.random() * 60)}px`);
      bit.style.setProperty('--h', String(Math.floor(Math.random() * 360)));
      pop.append(bit);
    }
    pop.addEventListener('animationend', (ev) => { if (ev.animationName === 'cheer-pop') pop.remove(); });
    document.body.append(pop);
    b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
  });
  return b;
}

/** What is happening on the crew's watch right now (for the CREW board). */
export function crewActivity(): { who: CrewId; activity: Activity; watchLeft: number; next: CrewId } {
  return { who: store.watch.who, activity, watchLeft: Math.max(0, WATCH_MS - (store.watch.elapsed ?? 0)), next: nextInLine(store.watch.who) };
}

function addMark(tile: string, kind: Mark['kind']) {
  store.marks.push({ tile, kind, x: rand(15, 80), y: rand(20, 80), r: kind === 'coffee' ? rand(-30, 30) : rand(0, 360) });
  if (store.marks.length > 12) store.marks.shift();
  renderMarks();
}
function addNote(who: CrewId, text: string, tile: string) {
  store.notes.push({ id: store.nextNote++, who, text, tile, tilt: rand(-5, 5) });
  if (store.notes.length > 4) store.notes.shift();
  renderNotes();
}

/* Glows sit above the dark cabin (on <body>), so they follow their tile every
   frame: scrolling, resizing or moving tiles never leaves them behind. */
const ghosts = new Map<HTMLElement, HTMLElement>();   // glow → tile
let ghostRaf = 0;
function trackGhosts() {
  for (const [glow, tile] of ghosts) {
    if (!glow.isConnected) { ghosts.delete(glow); continue; }
    // write only when the tile actually moved: a style write every frame costs a layout every frame
    const r = tile.getBoundingClientRect();
    const key = `${r.left}|${r.top}|${r.width}|${r.height}`;
    if (glow.dataset.at === key) continue;
    glow.dataset.at = key;
    glow.style.transform = `translate(${r.left}px, ${r.top}px)`;
    glow.style.width = `${r.width}px`;
    glow.style.height = `${r.height}px`;
  }
  ghostRaf = ghosts.size ? requestAnimationFrame(trackGhosts) : 0;
}

/** The crew member's hand at the console: a torch-glow over the tile and a label. Persistent ones stay until removed. */
function ghost(tileId: string, who: CrewId, text: string, tone: WatchEvent['tone'], persistent = false): HTMLElement | null {
  const tile = document.querySelector<HTMLElement>(`.dash > .tile[data-tile-id="${tileId}"]`);
  if (!tile) return null;
  const c = crewInfo(who);
  const glow = el('div', { class: `crew-ghost tone-${tone}${persistent ? ' working' : ''}` });
  glow.append(el('span', { class: 'cg-label' }, [
    el('span', { class: 'cg-who', textContent: c.call }),
    el('span', { class: 'cg-text', textContent: text }),
  ]));
  if (!persistent) glow.addEventListener('animationend', (e) => { if (e.animationName === 'cg-life') glow.remove(); });
  document.body.append(glow);
  ghosts.set(glow, tile);
  if (!ghostRaf) trackGhosts();
  if (!persistent) { if (tone === 'bad') sfx.clunk(); else sfx.tick(); }
  return glow;
}

/* ---- marks and notes ------------------------------------------------------ */
/*
 * A mark never takes clicks itself (it would block the controls under it).
 * Instead, bringing the pointer over one shows a small WIPE tab beside it;
 * clicking the tab wipes the mark off the panel.
 */
function renderMarks() {
  document.querySelectorAll('.crew-mark, .crew-mark-wipe').forEach((m) => m.remove());
  for (const m of store.marks) {
    const tile = document.querySelector<HTMLElement>(`.dash > .tile[data-tile-id="${m.tile}"]`);
    if (!tile) continue;
    const d = el('div', { class: `crew-mark ${m.kind}` });
    d.style.left = `${m.x}%`; d.style.top = `${m.y}%`;
    d.style.rotate = `${m.r}deg`;
    const wipe = el('button', { class: 'crew-mark-wipe', type: 'button', textContent: 'WIPE', title: m.kind === 'scorch' ? 'Wipe the scorch mark off' : 'Wipe the coffee ring off' });
    wipe.style.left = `${m.x}%`; wipe.style.top = `${m.y}%`;
    wipe.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = store.marks.indexOf(m);
      if (i < 0) return;
      store.marks.splice(i, 1);
      save();
      sfx.tick();
      wipe.remove();
      d.classList.add('wiping');
      d.addEventListener('animationend', () => d.remove(), { once: true });
    });
    tile.append(d, wipe);
  }
}
// show a mark's WIPE tab while the pointer is over the mark (or the tab)
let markRaf = 0;
window.addEventListener('pointermove', (e) => {
  if (markRaf || !store.marks.length) return;
  markRaf = requestAnimationFrame(() => {
    markRaf = 0;
    document.querySelectorAll<HTMLElement>('.crew-mark:not(.wiping)').forEach((d) => {
      const r = d.getBoundingClientRect();
      const near = e.clientX > r.left - 8 && e.clientX < r.right + 40 && e.clientY > r.top - 8 && e.clientY < r.bottom + 24;
      (d.nextElementSibling as HTMLElement | null)?.classList.toggle('near', near);
    });
  });
}, { passive: true });

let notesBox: HTMLElement | null = null;
function renderNotes() {
  if (!notesBox) {
    notesBox = el('div', { class: 'crew-notes' });
    document.querySelector('.console')?.append(notesBox);
  }
  notesBox.replaceChildren(...store.notes.map((n) => {
    const c = crewInfo(n.who);
    const note = el('button', { class: 'crew-note', type: 'button', title: `${c.name} · click to peel off` }, [
      el('span', { class: 'cn-tape' }),
      el('span', { class: 'cn-text', textContent: n.text }),
    ]);
    note.style.rotate = `${n.tilt}deg`;
    note.addEventListener('click', () => {
      note.classList.add('peel');
      sfx.peel();
      window.setTimeout(() => { store.notes = store.notes.filter((x) => x.id !== n.id); save(); renderNotes(); }, 320);
    });
    return note;
  }));
}

/** Handwritten summary of the crew watch, slid onto the console as your shift starts. */
function showHandover() {
  const w = store.watch;
  const c = crewInfo(w.who);
  const all = w.events;
  const evs = all.filter((e) => !e.handover && !e.repair);
  // nothing happened on their watches but hand-overs: no slip
  if (!evs.length && !all.some((e) => e.repair) && !store.leftover) { store.watch.events = []; return; }
  const slips = evs.filter((e) => e.tone === 'bad').length;
  const dh = all.reduce((s, e) => s + (e.hull ?? 0), 0);
  const dc = all.reduce((s, e) => s + (e.credits ?? 0), 0);
  const stood = [...new Set(all.map((e) => crewInfo(e.who).call))];
  const lines: string[] = [`${evs.length} fault${evs.length === 1 ? '' : 's'} handled${slips ? `, ${slips} slip${slips > 1 ? 's' : ''}` : ''}.`];
  const seams = all.filter((e) => e.repair).length;
  if (seams) lines.push(`${seams} hull seam${seams > 1 ? 's' : ''} patched.`);
  if (dh) lines.push(`Hull ${dh > 0 ? '+' : ''}${dh.toFixed(1)}%.`);
  if (dc) lines.push(`${dc > 0 ? '+' : '−'}$${Math.abs(dc)} ${dc > 0 ? 'survey pay' : 'in parts'}.`);
  if (store.leftover) lines.push(`Left you: ${info(store.leftover.fault).label}. It is still burning!`);
  const last = evs.slice(-3).reverse().map((e) => `· ${crewInfo(e.who).initials}: ${e.text}`);
  const slip = el('div', { class: 'handover', role: 'status' } as any, [
    el('span', { class: 'ho-head', textContent: `WATCH HANDOVER · ${(stood.length ? stood : [c.call]).join(', ')}` }),
    ...lines.map((t) => el('span', { class: 'ho-line', textContent: t })),
    ...last.map((t) => el('span', { class: 'ho-ev', textContent: t })),
    el('span', { class: 'ho-sign', textContent: `— ${c.initials}` }),
  ]);
  // out on a click or after 9 s; removed by timer, so it can never get stuck on screen
  let gone = false;
  const dismiss = () => { if (gone) return; gone = true; slip.classList.add('out'); window.setTimeout(() => slip.remove(), 400); };
  slip.addEventListener('click', dismiss);
  window.setTimeout(dismiss, 9000);
  document.querySelectorAll('.handover').forEach((old) => old.remove());
  document.body.append(slip);
  store.watch.events = [];
}

/* ---- start --------------------------------------------------------------- */
export function initCrew() {
  issueRequests();
  save();
  renderMarks();
  renderNotes();
  window.clearInterval(watchTimer);
  watchTimer = window.setInterval(watchTick, 1000);
  bus.on((e) => { if (e.type === 'layout') renderMarks(); });
}
