/**
 * Shifts: the core loop. A shift is a timed watch during which faults
 * trigger on their own. Difficulty ramps inside the shift (cautions early,
 * criticals later). Only one fault runs at a time, with long calm stretches
 * between them (and some watches calmer than others), so that the faults the
 * ship's surroundings bring (campaign.ts: belts, giants, nebulae…) stand out.
 * Each shift ends with a report card. Under the Directorate, shifts no
 * longer pay: they keep the ship (and the cargo) alive and earn rank; money
 * comes from trade (campaign.ts). Rank bounties and ribbons still pay.
 *
 * Stakes: the ship's hull integrity carries over from shift to shift. Slow
 * responses, mistakes and escalations wear it down (criticals much faster
 * than cautions); at 0% the shift fails with a console blackout. Finished
 * shifts buy routine repairs, clean shifts a lot more.
 *
 * The TASKS triggers stay as a separate training mode and are
 * locked while a shift runs.
 */
import { bus, el } from './utils';
import { sfx } from './sfx';
import { controls, throttles } from './widgets';
import { persist } from './persist';
import { isBeingFlown } from './maneuver';
import { activeFaults, cancelAllFaults, startFault, type Pattern } from './faults';
import { RANKS, isUnlocked, listTiles, needsThrottles, rankIndex, ribbonsBetween, titleCase, unlocksAt, type Ribbon } from './ranks';
import { orders } from './orders';

/* ---- fault catalog ------------------------------------------------------ */

export type Severity = 'caution' | 'critical';
export interface FaultInfo {
  name: Pattern;
  label: string;
  code: string;        // manual entry
  severity: Severity;
  /** Knock the procedure's controls out of position. */
  scramble: () => void;
}

export const CATALOG: FaultInfo[] = [
  { name: 'sawtooth', label: 'SAWTOOTH', code: 'II-1', severity: 'caution', scramble: () => {
    controls.get('lever:MIX')?.(78);
    controls.get('btn:AUTOPILOT')?.(false);
  } },
  { name: 'flatline', label: 'FLATLINE', code: 'II-2', severity: 'caution', scramble: () => {
    controls.get('radio:BAND')?.(0); // VHF
    controls.get('btn:DECODE')?.(false);
    controls.get('btn:RELAY')?.(false);
  } },
  { name: 'drift', label: 'DRIFT', code: 'II-3', severity: 'caution', scramble: () => {
    controls.get('ign:IGNITION')?.(2);      // ON
    controls.get('ign:AUX IGNITION')?.(0);  // OFF: must be turned through to START
  } },
  { name: 'spikes', label: 'HULL STRIKE', code: 'II-4', severity: 'critical', scramble: () => {
    controls.get('tog:SHIELDS')?.(false);
    controls.get('tog:CLOAK')?.(false);
    controls.get('lever:MAIN')?.(65);
    controls.get('btn:PRIORITY')?.(false);
    controls.get('lever:RCS')?.(10);
    controls.get('btn:TRACK')?.(false);
  } },
  { name: 'carrier', label: 'CARRIER SLIP', code: 'II-6', severity: 'caution', scramble: () => {
    controls.get('knob:FINE TUNE')?.(0);
    controls.get('knob:RF GAIN')?.(20);
    controls.get('btn:TRACK')?.(false);
  } },
  { name: 'oscillation', label: 'RESONANCE', code: 'II-7', severity: 'critical', scramble: () => {
    controls.get('btn:NARROW')?.(false);
    controls.get('lever:AUX')?.(70);
    controls.get('knob:FINE TUNE')?.(0);
    controls.get('tog:GRAV GEN')?.(true);
    controls.get('radio:FLIGHT MODE')?.(2); // CRUISE
  } },
  { name: 'overheat', label: 'OVERHEAT', code: 'II-8', severity: 'critical', scramble: () => {
    controls.get('lever:MAIN')?.(70);
    controls.get('lever:MIX')?.(70);
    controls.get(`tog:${orders.coolant()}`)?.(true); // this shift's coolant loop (watch orders)
  } },
  { name: 'radiation', label: 'RADIATION', code: 'II-9', severity: 'critical', scramble: () => {
    controls.get('tog:LIFE SUPP')?.(false);
    controls.get('btn:ABORT')?.(false);
    controls.get('knob:RF GAIN')?.(80);
  } },
  { name: 'collision', label: 'COLLISION', code: 'II-10', severity: 'critical', scramble: () => {
    // the radar is left as it is: a dark radar has to be switched on, a running one just carries on
    controls.get('btn:SCAN')?.(false);
    controls.get('btn:AUTOPILOT')?.(true);
    controls.get('lever:RCS')?.(15);
    controls.get('radio:FLIGHT MODE')?.(2); // CRUISE
  } },
  { name: 'gravity', label: 'GRAVITY WELL', code: 'II-11', severity: 'critical', scramble: () => {
    // the planetary view is left as it is; the fault picks a planet that is not on it
    controls.get('radio:FLIGHT MODE')?.(2); // CRUISE
    controls.get('lever:MAIN')?.(15);
  } },
];
export const info = (name: Pattern) => CATALOG.find((f) => f.name === name)!;

/* ---- career storage (kept apart from control positions, so a panel reset
        does not wipe the player's money) ----------------------------------- */

const CAREER_KEY = 'atlas-vii:career:v1';
const HISTORY_MAX = 60;

/** One fault in the service log (solved, or left burning at the end of a shift). */
export interface FaultLog {
  at: number;                 // Date.now() when it ended
  name: Pattern;
  mode: 'shift' | 'training';
  outcome: 'resolved' | 'unresolved';
  ms: number;
  mistakes: number;
  grade: string | null;       // S / A / B / C, null if unresolved
  pay: number;                // credits earned (training pays nothing)
  memory?: boolean;           // solved without opening the manual
}
/** One finished shift in the service log. */
export interface ShiftLog {
  at: number;
  shiftNo: number;
  durationMs: number;
  /** How long the ship sailed under you, overtime past the watch included (older logs lack it). */
  sailMs?: number;
  early: boolean;
  total: number;
  resolved: number;
  avgResponseMs: number | null;
  mistakes: number;
  damage: number;
  grade: string;
  basePay: number;
  bonusPay: number;
  pay: number;
  failed?: boolean;           // hull reached 0%
  hullStart?: number;
  hullEnd?: number;           // after repairs
  bestStreak?: number;        // longest run of clean fixes
  points?: number;            // service points earned
}
interface Career {
  credits: number;
  shifts: number;
  bestGrade: string | null;
  longestStreak: number;       // most clean fixes in a row, any shift
  xp: number;                  // service points: every shift's score, they set the rank
  hull: number;                // hull integrity %, 0..100
  faultLog: FaultLog[];        // newest first
  shiftLog: ShiftLog[];        // newest first
  commissions: Commission[];   // one per rank above Cadet, oldest first
  filedRank: number;           // highest commission whose certificate has been filed (the insignia shown)
}
/** A promotion on record: the certificate filed in the logbook. */
export interface Commission { rank: number; at: number | null; shiftNo: number | null }
const fresh = (): Career => ({ credits: 0, shifts: 0, bestGrade: null, longestStreak: 0, xp: 0, hull: 100, faultLog: [], shiftLog: [], commissions: [], filedRank: 0 });
const career: Career = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(CAREER_KEY) || '{}');
    const c: Career = { ...fresh(), ...saved };
    // faults since removed from the game (FUEL MISMATCH) leave the log
    c.faultLog = c.faultLog.filter((f) => CATALOG.some((k) => k.name === f.name));
    // records from before ranks existed: credit past shifts (fault pay ≈ half the score)
    if (saved.xp == null) c.xp = Math.round(c.shiftLog.reduce((s, x) => s + (x.basePay ?? 0), 0) * 2);
    // ranks earned before commissions were kept: on record, undated, already filed
    if (saved.commissions == null) {
      const r = rankIndex(c.xp);
      c.commissions = Array.from({ length: r }, (_, k) => ({ rank: k + 1, at: null, shiftNo: null }));
      c.filedRank = r;
    }
    // ranks added to the ladder below a career's points: on record, undated, already filed
    const held = rankIndex(c.xp);
    for (let k = 1; k <= held; k++) {
      if (c.commissions.some((x) => x.rank === k)) continue;
      c.commissions.push({ rank: k, at: null, shiftNo: null });
      c.filedRank = Math.max(c.filedRank, k);
    }
    c.commissions = c.commissions.filter((x) => x.rank <= held).sort((a, b) => a.rank - b.rank);
    c.filedRank = Math.min(c.filedRank, held);
    return c;
  } catch {
    return fresh();
  }
})();
const saveCareer = () => {
  try { localStorage.setItem(CAREER_KEY, JSON.stringify(career)); } catch { /* storage blocked */ }
};

function logFault(entry: FaultLog) {
  career.faultLog.unshift(entry);
  career.faultLog.length = Math.min(career.faultLog.length, HISTORY_MAX);
  saveCareer();
  bus.emit({ type: 'stats', source: 'fault' });
}

/** Read-only view of the service record for the statistics board. */
export const stats = {
  faults: (): readonly FaultLog[] => career.faultLog,
  shifts: (): readonly ShiftLog[] => career.shiftLog,
  shiftsWorked: () => career.shifts,
  bestGrade: () => career.bestGrade,
  shiftsFailed: () => career.shiftLog.filter((x) => x.failed).length,
  longestStreak: () => career.longestStreak,
};

/** Service points and clearance rank. */
export const service = {
  xp: () => career.xp,
  rank: () => rankIndex(career.xp),
  /** Pay grade multiplier of the current rank. */
  payGrade: () => RANKS[rankIndex(career.xp)].pay,
  commissions: (): readonly Commission[] => career.commissions,
  /** The rank whose insignia is worn: promotions show once their certificate is filed. */
  filedRank: () => Math.min(career.filedRank, rankIndex(career.xp)),
  /** The promotion ceremony is over: wear the new insignia. */
  fileCommission(rank: number) {
    if (rank <= career.filedRank) return;
    career.filedRank = rank;
    saveCareer();
    bus.emit({ type: 'rank-filed', source: 'shift', value: rank });
  },
  /** DEV CONTROLS: straight to the start of a rank, up or down, with its papers filed. No ceremony, no bounty. */
  setRank(rank: number) {
    const to = Math.max(0, Math.min(RANKS.length - 1, rank));
    career.xp = RANKS[to].xp;
    career.commissions = career.commissions.filter((c) => c.rank <= to);
    for (let k = 1; k <= to; k++) {
      if (!career.commissions.some((c) => c.rank === k)) career.commissions.push({ rank: k, at: Date.now(), shiftNo: null });
    }
    career.filedRank = to;
    saveCareer();
    bus.emit({ type: 'rank-filed', source: 'dev', value: to });
  },
};

/** Credits ($): earned by trade, tribute and Directorate orders; rank bounties and ribbons. */
export const wallet = {
  get: () => career.credits,
  add(amount: number, reason = 'shift') {
    career.credits += Math.round(amount);
    saveCareer();
    bus.emit({ type: 'wallet', source: reason, value: career.credits });
  },
  /** Take credits if there are enough; false (and nothing taken) otherwise. */
  spend(amount: number, reason = 'purchase'): boolean {
    if (amount > career.credits) return false;
    career.credits -= Math.round(amount);
    saveCareer();
    bus.emit({ type: 'wallet', source: reason, value: career.credits });
    return true;
  },
};

export const formatCredits = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** Hull integrity (%), persistent across shifts. */
export const hull = {
  get: () => career.hull,
  /** Off-shift repairs (the REPAIRS drawer). Returns the points actually restored. */
  repair(amount: number, reason = 'weld'): number {
    if (running || amount <= 0) return 0;
    const before = career.hull;
    setHull(before + amount, reason, true);
    return career.hull - before;
  },
  /** On-shift patch (a crew member you asked for help). Returns the points restored. */
  patch(amount: number, reason = 'crew-help'): number {
    if (!running || failing || amount <= 0) return 0;
    const before = career.hull;
    setHull(before + amount, reason);
    return career.hull - before;
  },
  /** A hit in a fight, on shift or off. On shift it can breach the hull (the shift fails); off shift it stops at 1 %. */
  hit(amount: number, reason = 'combat'): number {
    if (amount <= 0) return 0;
    const before = career.hull;
    if (running) { if (!failing) damage(amount, reason); }
    else setHull(Math.max(1, before - amount), reason, true);
    return before - career.hull;
  },
  /** Off-shift wear (a crew member's slip). Never takes the hull below `floor`. Returns the points lost. */
  wear(amount: number, floor = 15, reason = 'crew'): number {
    if (running || amount <= 0 || career.hull <= floor) return 0;
    const before = career.hull;
    setHull(Math.max(floor, before - amount), reason, true);
    return before - career.hull;
  },
};

/* ---- hooks for the crew (crew.ts) ----------------------------------------- */
type DamageFilter = (amount: number, reason: string, fault?: FaultInfo) => number;
let damageFilter: DamageFilter | null = null;
/** Let something soften hull damage on shift (a crew member taking a hit). */
export function setDamageFilter(f: DamageFilter | null) { damageFilter = f; }
/** Let the campaign bias which faults break out (contested lanes: ambushes, jamming). */
let faultBias: ((f: FaultInfo) => number) | null = null;
export function setFaultBias(f: ((f: FaultInfo) => number) | null) { faultBias = f; }
/** Let the campaign tighten the calm between faults (× on the gap; below 1 = busier). */
let paceScale: (() => number) | null = null;
export function setPaceScale(f: (() => number) | null) { paceScale = f; }
/** Is the ship standing in port? Nothing breaks out there: faults belong to the journey. */
let portCheck: (() => boolean) | null = null;
export function setPortCheck(f: (() => boolean) | null) { portCheck = f; }
export const isInPort = () => portCheck?.() ?? false;
/** Let the campaign add a section to the end-of-shift report (cargo, sector). */
let reportExtras: (() => HTMLElement | null) | null = null;
export function setReportExtras(f: (() => HTMLElement | null) | null) { reportExtras = f; }
let openingFault: Pattern | null = null;
/** Make this fault the first one of the next shift (left over from a crew watch). */
export function queueOpeningFault(name: Pattern | null) { openingFault = name; }
let hullSavedAt = 0;
function setHull(v: number, reason: string, save = false) {
  const prev = career.hull;
  career.hull = Math.max(0, Math.min(100, v));
  if (career.hull === prev) return;
  const now = performance.now();
  if (save || now - hullSavedAt > 2000) { hullSavedAt = now; saveCareer(); }
  bus.emit({ type: 'hull', source: reason, value: { hull: career.hull, delta: career.hull - prev } });
}

/* ---- tuning ------------------------------------------------------------- */

const SHIFT_MS = 5 * 60 * 1000;
const FIRST_FAULT_MS: [number, number] = [15000, 32000];   // the first fault, somewhere in this window
const QUIET_END_MS = 25000;           // no new faults this close to the end
const MIN_GAP_MS = 5000;              // calm between one fault ending and the next starting
const PAR_MS: Record<Severity, number> = { caution: 35000, critical: 70000 };
const BASE_PAY: Record<Severity, number> = { caution: 40, critical: 90 };
/* Fewer faults a watch than there used to be: each one scores more, so rank comes about as fast. */
const BASE_SCORE: Record<Severity, number> = { caution: 160, critical: 320 };
const MISTAKE_SCORE = 50;
/** Cleared "from memory" (the manual stayed shut the whole time): score and pay × this. */
export const MEMORY_BONUS = 1.25;
/** Shifts no longer pay (the Directorate pays for trade): no grade bonus either. */
const GRADE_BONUS: Record<string, number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
/** Fault pay on shift. Kept as a switch: the Directorate campaign turned it off. */
const FAULT_PAY = false;
const GRADES = ['S', 'A', 'B', 'C', 'D', 'F'];

/* Hull wear (percentage points). A fault left alone wears the hull once its
   grace time is up; reaching CRITICAL doubles the rate. */
const WEAR = {
  graceMs: { caution: 15000, critical: 10000 } as Record<Severity, number>,
  perSec: { caution: 0.05, critical: 0.12 } as Record<Severity, number>,
  mistake: { caution: 1, critical: 2.5 } as Record<Severity, number>,
  strain: { graceMs: 4000, perSec: 0.12 },               // flown way off level (horizon.ts)
  criticalHit: 3,                                        // fault escalates to CRITICAL
  unresolved: { caution: 3, critical: 6 } as Record<Severity, number>,
  rookieScale: 0.5,                                      // first two shifts: half damage
};
const REPAIR = { routine: 8, clean: 20 };                // after a finished shift
/** Clean fixes in a row multiply a fault's score and pay: 1×, 1.25×, 1.5× … up to 2×. */
const streakMult = (n: number) => (n <= 1 ? 1 : Math.min(2, 1 + 0.25 * (n - 1)));
export const currentStreak = () => ({ count: streak, mult: streakMult(streak) });
const PATCH_TO = 50;                                     // emergency repairs after a failed shift
const BLACKOUT_MS = 3600;

/* ---- shift state -------------------------------------------------------- */

interface FaultRecord {
  name: Pattern;
  severity: Severity;
  startedAt: number;
  endedAt: number | null;
  mistakes: number;
  level: number;               // escalation level (3 = CRITICAL)
  mult: number;                // streak multiplier earned when it was cleared
  peeked: boolean;             // the manual was open at some point while it ran
  outcome: 'resolved' | 'unresolved' | null;
}

let running = false;
let startedAt = 0;
let shiftNo = 0;                       // this shift's number in the career (1 = first ever)
let records: FaultRecord[] = [];
let nextAt = 0;                        // when the next fault may start (none running)
let lastName: Pattern | null = null;
let tickTimer: number | undefined;
let failing = false;                   // hull gone: blackout running, report pending
let hullAtStart = 100;
let streak = 0;                        // clean fixes in a row this shift
let bestStreak = 0;
let lastTick = 0;
let wasInPort = false;                 // at the last tick: leaving port starts the wait for the first fault afresh
let timeUp = false;                    // the clock ran out: waiting for the operator to end the shift

const open = (name: Pattern) => records.find((r) => r.name === name && r.outcome === null);
export const isShiftRunning = () => running;
/** Time left on the running shift (ms), 0 when none runs. */
export const shiftTimeLeft = () => (running ? Math.max(0, SHIFT_MS - (performance.now() - startedAt)) : 0);

/** Random spacing between faults: generous early, tighter late. */
/** This watch's own pace: most are ordinary, a fair share are calm (× on every gap). */
let watchPace = 1;
const rollWatchPace = () => { const r = Math.random(); return r < 0.3 ? 1.5 + Math.random() * 0.4 : r < 0.85 ? 1 + Math.random() * 0.25 : 0.85; };
/** Calm before the first fault of a watch, or of a journey begun during one. */
const firstFaultIn = () => (FIRST_FAULT_MS[0] + Math.random() * (FIRST_FAULT_MS[1] - FIRST_FAULT_MS[0])) * Math.min(1.3, watchPace);
/** Calm between faults: long early, shorter late; scaled by the watch's pace and the ship's surroundings. */
const gap = (t: number) => {
  const base = t < 0.35 ? 30000 + Math.random() * 25000 : t < 0.7 ? 22000 + Math.random() * 18000 : 16000 + Math.random() * 16000;
  return Math.max(MIN_GAP_MS, base * watchPace * (paceScale?.() ?? 1));
};

/** With the throttles dead, nothing breaks that needs them to be put right. */
export const canBreakOut = (name: Pattern) => !throttles.dead || !needsThrottles(name);
/** The throttles have just died: call off, and off the record, whatever could only be cleared with them. */
export function standDownThrottleFaults() {
  const names = activeFaults().filter(needsThrottles);
  if (!names.length) return;
  records = records.filter((r) => r.outcome !== null || !names.includes(r.name));
  for (const name of names) bus.emit({ type: 'fault', source: name, value: false });
  nextAt = performance.now() + gap((performance.now() - startedAt) / SHIFT_MS);
}

/** Pick the next fault for this point in the shift (t = 0..1). */
function pick(t: number): FaultInfo | null {
  const first = shiftNo <= 1;
  const cleared = CATALOG.filter((f) => isUnlocked(f.name, career.xp) && canBreakOut(f.name));
  const weight = (f: FaultInfo) => {
    if (f.name === lastName && cleared.length > 1) return 0;   // no repeats, unless it is all a Cadet is cleared for
    if (f.severity === 'caution') return t < 0.7 ? 3 : 1;
    // criticals: none early, a few mid-shift, most late (gentler on a first shift)
    if (t < 0.35) return 0;
    if (t < 0.7) return first ? 0.5 : 1;
    return first ? 1.5 : 3;
  };
  const pool = cleared.map((f) => ({ f, w: weight(f) * (faultBias?.(f) ?? 1) })).filter((x) => x.w > 0);
  const total = pool.reduce((s, x) => s + x.w, 0);
  if (!total) return null;
  let r = Math.random() * total;
  for (const x of pool) if ((r -= x.w) <= 0) return x.f;
  return pool[pool.length - 1].f;
}

/* ---- from memory: was the manual opened while a fault ran? ---------------- */
let manualOpen = false;
/** Training faults (no record): opened the manual since this fault began? */
const trainingPeeked = new Map<Pattern, boolean>();
bus.on((e) => {
  if (e.type === 'guidebook') {
    manualOpen = Boolean(e.value);
    if (manualOpen) {
      records.forEach((r) => { if (r.outcome === null) r.peeked = true; });
      trainingPeeked.forEach((_, k) => trainingPeeked.set(k, true));
    }
  }
  if (e.type === 'fault-started') trainingPeeked.set(e.source as Pattern, manualOpen);
});
const memoryMult = (r: FaultRecord | undefined) => (r && !r.peeked ? MEMORY_BONUS : 1);

function trigger(f: FaultInfo) {
  sfx.warn();
  flash();
  f.scramble();
  startFault(f.name);
  lastName = f.name;
  records.push({ name: f.name, severity: f.severity, startedAt: performance.now(), endedAt: null, mistakes: 0, level: 0, mult: 1, peeked: manualOpen, outcome: null });
}

/* ---- safe mode: nothing breaks while it is on (switch in the DEV CONTROLS drawer) ---- */
// its switch is only there on the dev server: a save that has it on must not be stuck with it in the published game
let safeMode = import.meta.env.DEV && persist.get<boolean>('safe-mode', false);
export const isSafeMode = () => safeMode;
/** On: stand down whatever is burning, off the record, and start no more faults. Off: the next one is a normal gap away. */
export function setSafeMode(on: boolean) {
  if (on === safeMode) return;
  safeMode = on;
  persist.set('safe-mode', on);
  if (on) {
    if (running) records = records.filter((r) => r.outcome !== null);   // called off, not failed
    cancelAllFaults();
  } else if (running) {
    nextAt = performance.now() + gap((performance.now() - startedAt) / SHIFT_MS);
  }
  bus.emit({ type: 'safe-mode', source: 'shift', value: on });
}

/** When she started straining, way off level (horizon.ts); null while she is not. */
let strainSince: number | null = null;
bus.on((e) => { if (e.type === 'horizon-strain') strainSince = e.value ? performance.now() : null; });

/** Take hull damage during a shift; at 0% the shift fails. */
function damage(amount: number, reason: string, fault?: FaultInfo) {
  if (!running || failing || amount <= 0) return;
  if (damageFilter) amount = damageFilter(amount, reason, fault);
  if (amount <= 0) return;
  setHull(career.hull - amount * (shiftNo <= 2 ? WEAR.rookieScale : 1), reason);
  if (career.hull <= 0) fail();
}

function tick() {
  if (!running || failing) return;
  const now = performance.now();
  const dt = (now - (lastTick || now)) / 1000;
  lastTick = now;
  // slow response: open faults wear the hull once their grace time is up
  for (const r of records) {
    if (r.outcome !== null || now - r.startedAt < WEAR.graceMs[r.severity]) continue;
    damage(WEAR.perSec[r.severity] * (r.level >= 3 ? 2 : 1) * dt, 'wear');
    if (failing) return;
  }
  if (strainSince !== null && now - strainSince >= WEAR.strain.graceMs) {
    damage(WEAR.strain.perSec * dt, 'attitude');
    if (failing) return;
  }
  const elapsed = now - startedAt;
  const t = elapsed / SHIFT_MS;
  paintClock(Math.max(0, SHIFT_MS - elapsed));
  if (elapsed >= SHIFT_MS) {
    if (!timeUp) {
      timeUp = true;
      sfx.clunk();
      bus.emit({ type: 'shift', source: 'shift', value: 'timeup' });
    }
    return;
  }
  if (SHIFT_MS - elapsed < QUIET_END_MS || safeMode) return;

  // nothing breaks out in port; once she is away, the first fault takes as long as at the start of a watch
  if (isInPort()) { wasInPort = true; return; }
  if (wasInPort) { wasInPort = false; nextAt = now + firstFaultIn(); }
  // nothing breaks out during a takeoff or a landing, nor in the first moments after it
  if (isBeingFlown()) { nextAt = Math.max(nextAt, now + 8000); return; }
  const live = activeFaults();
  if (live.length === 0 && now >= nextAt) {
    const left = openingFault && canBreakOut(openingFault) ? CATALOG.find((x) => x.name === openingFault) : null;
    openingFault = null;
    const f = left ?? pick(t);
    if (f) trigger(f);
  }
}

/** What the per-fault feedback (stamp, crew radio) shows for one cleared fault. */
export interface ClearedFault {
  name: Pattern;
  mode: 'shift' | 'training';
  ms: number;
  mistakes: number;
  grade: string;
  streak: number;    // clean fixes in a row, this one included (0 if it was not clean)
  mult: number;      // streak multiplier applied to its score and pay
  pay: number;       // credits it earned (training pays nothing)
  memory: boolean;   // solved without opening the manual
}

// A fault was cleared: grade it, run the streak, and tell the feedback layer.
// (This runs before the 'fault-ended' handler below, which logs it.)
bus.on((e) => {
  if (e.type !== 'fault-resolved') return;
  const v = e.value as { ms: number; mistakes: number };
  const name = e.source as Pattern;
  if (!running || failing) {
    // training: graded and logged, but no streak and no pay
    const memory = trainingPeeked.get(name) === false;
    logFault({ at: Date.now(), name, mode: 'training', outcome: 'resolved', ms: v.ms, mistakes: v.mistakes, grade: faultGrade(name, v.ms, v.mistakes), pay: 0, memory });
    bus.emit({ type: 'fault-cleared', source: name, value: { name, mode: 'training', ms: v.ms, mistakes: v.mistakes, grade: faultGrade(name, v.ms, v.mistakes), streak: 0, mult: 1, pay: 0, memory } satisfies ClearedFault });
    return;
  }
  const r = open(name);
  const ms = r ? performance.now() - r.startedAt : v.ms;
  const clean = v.mistakes === 0;
  streak = clean ? streak + 1 : 0;
  bestStreak = Math.max(bestStreak, streak);
  if (bestStreak > career.longestStreak) { career.longestStreak = bestStreak; saveCareer(); }
  const mult = clean ? streakMult(streak) : 1;
  if (r) r.mult = mult;
  const severity = info(name).severity;
  bus.emit({ type: 'streak', source: 'shift', value: { count: streak, mult: streakMult(streak) } });
  bus.emit({ type: 'fault-cleared', source: name, value: { name, mode: 'shift', ms, mistakes: v.mistakes, grade: faultGrade(name, ms, v.mistakes), streak, mult, pay: Math.round(faultPay(severity, ms, v.mistakes) * mult * memoryMult(r)), memory: Boolean(r && !r.peeked) } satisfies ClearedFault });
});

bus.on((e) => {
  if (!running) return;
  if (e.type === 'fault-escalated') {
    const r = open(e.source as Pattern);
    if (!r) return;
    r.mistakes++;
    r.level = Number(e.value);
    if (streak > 0) {
      // a mistake breaks the clean streak
      bus.emit({ type: 'streak-broken', source: 'shift', value: streak });
      streak = 0;
      bus.emit({ type: 'streak', source: 'shift', value: { count: 0, mult: 1 } });
    }
    damage(WEAR.mistake[r.severity] + (r.level >= 3 ? WEAR.criticalHit : 0), 'mistake', info(r.name));
  }
  if (e.type === 'fault-ended') {
    const r = open(e.source as Pattern);
    if (!r) return;
    r.endedAt = performance.now();
    r.outcome = e.value === 'resolved' ? 'resolved' : 'unresolved';
    const ms = r.endedAt - r.startedAt;
    if (r.outcome === 'resolved') {
      logFault({ at: Date.now(), name: r.name, mode: 'shift', outcome: 'resolved', ms, mistakes: r.mistakes, grade: faultGrade(r.name, ms, r.mistakes), pay: Math.round(faultPay(r.severity, ms, r.mistakes) * r.mult * memoryMult(r)), memory: !r.peeked });
    } else {
      logFault({ at: Date.now(), name: r.name, mode: 'shift', outcome: 'unresolved', ms, mistakes: r.mistakes, grade: null, pay: 0 });
    }
    if (activeFaults().length === 0) {
      nextAt = performance.now() + gap((performance.now() - startedAt) / SHIFT_MS);
    }
  }
});

export function startShift() {
  if (running) return;
  cancelAllFaults();              // leave training mode
  running = true;
  shiftNo = career.shifts + 1;
  records = [];
  lastName = null;
  failing = false;
  lastTick = 0;
  timeUp = false;
  hullAtStart = career.hull;
  streak = 0;
  bestStreak = 0;
  startedAt = performance.now();
  watchPace = rollWatchPace();
  wasInPort = false;
  nextAt = startedAt + firstFaultIn();
  document.body.classList.add('shift-running');
  sfx.clunk();
  bus.emit({ type: 'shift', source: 'shift', value: 'started' });
  window.clearInterval(tickTimer);
  tickTimer = window.setInterval(tick, 250);
  tick();
}

/** Hull at 0% (or the ship shut down in a fight): black the console out, then file the failed shift. */
function fail(title?: string, sub?: string) {
  if (failing) return;
  failing = true;
  window.clearInterval(tickTimer);
  cancelAllFaults();   // the fault-ended handler logs them as unsolved
  blackout(title, sub);
  window.setTimeout(() => finish(false, true), BLACKOUT_MS);
}

/** Length of a full watch, in ms. */
export const SHIFT_LENGTH_MS = SHIFT_MS;

/**
 * How many watches the running shift has sailed so far, or null with no shift on. Past the
 * 5-minute mark it keeps counting: the ship sails on at full speed until you end the shift.
 */
export function shiftProgress(): number | null {
  if (!running) return null;
  return (performance.now() - startedAt) / SHIFT_MS;
}

/** End the shift (time up, the operator stands down early, or the hull failed). */
export function finish(early: boolean, failed = false) {
  if (!running) return;
  if (failing && !failed) return;   // the blackout is already filing it
  if (!failed) {
    // whatever is still burning costs hull...
    for (const r of records) if (r.outcome === null) damage(WEAR.unresolved[r.severity], 'unresolved');
    if (failing) return;   // ...and that breached it: the blackout files the shift
  }
  // ...and counts against the operator
  const now = performance.now();
  const burning = records.filter((r) => r.outcome === null);
  for (const r of burning) { r.outcome = 'unresolved'; r.endedAt = now; }
  running = false;
  failing = false;
  timeUp = false;
  window.clearInterval(tickTimer);
  cancelAllFaults();
  for (const r of burning) logFault({ at: Date.now(), name: r.name, mode: 'shift', outcome: 'unresolved', ms: now - r.startedAt, mistakes: r.mistakes, grade: null, pay: 0 });
  document.body.classList.remove('shift-running');

  const report = grade(records, early, Math.min(SHIFT_MS, now - startedAt), failed);
  // hull: what this shift cost, then repairs
  report.hullStart = hullAtStart;
  report.damage = Math.round((hullAtStart - career.hull) * 10) / 10;
  const clean = !early && !failed && report.total > 0 && report.mistakes === 0 && report.resolved === report.total;
  report.repair = failed ? PATCH_TO - career.hull : early ? 0 : clean ? REPAIR.clean : REPAIR.routine;
  report.repairKind = failed ? 'EMERGENCY PATCH' : clean ? 'CLEAN SHIFT REPAIRS' : early ? 'NONE (STOOD DOWN)' : 'ROUTINE REPAIRS';
  setHull(failed ? PATCH_TO : career.hull + report.repair, 'repair', true);
  report.hullEnd = career.hull;
  career.shifts = shiftNo;
  // service points: the shift's score (half for a failed shift) feed the rank
  report.points = Math.round(report.score * (failed ? 0.5 : 1));
  report.xpBefore = career.xp;
  career.xp += report.points;
  report.xpAfter = career.xp;
  // milestone ribbons on the way, and a bounty for every rank gained
  report.ribbons = ribbonsBetween(report.xpBefore, report.xpAfter);
  const rankBefore = rankIndex(report.xpBefore), rankAfter = rankIndex(report.xpAfter);
  report.bounty = 0;
  for (let k = rankBefore + 1; k <= rankAfter; k++) {
    report.bounty += RANKS[k].bounty;
    career.commissions.push({ rank: k, at: Date.now(), shiftNo });
  }
  report.honours = report.bounty + report.ribbons.reduce((a, b) => a + b.pay, 0);
  career.shiftLog.unshift({
    at: Date.now(), shiftNo, durationMs: report.durationMs, sailMs: now - startedAt, early, total: report.total, resolved: report.resolved,
    avgResponseMs: report.avgResponseMs, mistakes: report.mistakes, damage: report.damage, grade: report.grade,
    basePay: report.basePay, bonusPay: report.bonusPay, pay: report.pay,
    failed, hullStart: report.hullStart, hullEnd: report.hullEnd, bestStreak, points: report.points,
  });
  career.shiftLog.length = Math.min(career.shiftLog.length, HISTORY_MAX);
  if (report.grade !== '—' && report.grade !== 'F' && (!career.bestGrade || GRADES.indexOf(report.grade) < GRADES.indexOf(career.bestGrade))) career.bestGrade = report.grade;
  saveCareer();
  if (report.pay > 0) wallet.add(report.pay, 'shift');
  if (report.honours > 0) wallet.add(report.honours, 'promotion');
  for (const b of report.ribbons) bus.emit({ type: 'ribbon', source: 'shift', value: b });
  bus.emit({ type: 'shift', source: 'shift', value: 'ended' });
  bus.emit({ type: 'stats', source: 'shift' });
  bus.emit({ type: 'xp', source: 'shift', value: career.xp });
  const before = rankIndex(report.xpBefore), after = rankIndex(report.xpAfter);
  if (after > before) bus.emit({ type: 'rank', source: 'shift', value: { from: before, to: after } });
  showReport(report);
}

/* ---- scoring ------------------------------------------------------------ */

/** 0..1: 1 = solved in half the par time or faster. */
const speedOf = (severity: Severity, ms: number) => { const par = PAR_MS[severity]; return Math.max(0, Math.min(1, (par - ms) / (par / 2))); };

/** Credits a fault solved on shift pays (nothing, while FAULT_PAY is off). */
function faultPay(severity: Severity, ms: number, mistakes: number): number {
  if (!FAULT_PAY) return 0;
  const base = BASE_PAY[severity];
  // the pay grade of your rank scales every fault's pay
  return Math.round(Math.max(base * 0.25, base * (1 + 0.5 * speedOf(severity, ms)) - mistakes * 10) * service.payGrade());
}

/** Grade one cleared fault: S / A / B / C from response time and mistakes. */
export function faultGrade(name: Pattern, ms: number, mistakes: number): string {
  const par = PAR_MS[info(name).severity];
  if (mistakes === 0 && ms <= par / 2) return 'S';
  if (mistakes <= 1 && ms <= par) return 'A';
  if (mistakes <= 2) return 'B';
  return 'C';
}

interface Report {
  shiftNo: number;
  early: boolean;
  durationMs: number;
  total: number;
  resolved: number;
  avgResponseMs: number | null;
  mistakes: number;
  damage: number;      // hull integrity lost this shift (percentage points)
  bestStreak: number;
  score: number;
  points: number;      // service points earned (score, halved on a failed shift)
  xpBefore: number;
  xpAfter: number;
  ribbons: Ribbon[];   // milestone ribbons earned this shift
  bounty: number;      // commission bounty for a promotion
  honours: number;     // ribbons + bounty, paid on top of the shift pay
  failed: boolean;
  hullStart: number;
  hullEnd: number;
  repair: number;
  repairKind: string;
  grade: string;
  basePay: number;
  bonusPay: number;
  pay: number;
  lines: { label: string; code: string; severity: Severity; outcome: string; ms: number; mistakes: number; pay: number }[];
}

function grade(list: FaultRecord[], early: boolean, durationMs: number, failed: boolean): Report {
  let score = 0, maxScore = 0, basePay = 0, mistakes = 0, respSum = 0, resolved = 0;
  const lines: Report['lines'] = [];
  for (const r of list) {
    const ms = (r.endedAt ?? performance.now()) - r.startedAt;
    mistakes += r.mistakes;
    maxScore += BASE_SCORE[r.severity] * 1.5;
    let pay = 0;
    if (r.outcome === 'resolved') {
      resolved++;
      respSum += ms;
      score += Math.max(0, BASE_SCORE[r.severity] * (1 + 0.5 * speedOf(r.severity, ms)) - r.mistakes * MISTAKE_SCORE) * r.mult * memoryMult(r);
      pay = faultPay(r.severity, ms, r.mistakes) * r.mult * memoryMult(r);
    }
    pay = Math.round(pay);
    basePay += pay;
    lines.push({ label: info(r.name).label, code: info(r.name).code, severity: r.severity, outcome: r.outcome === 'resolved' ? 'RESOLVED' : 'UNRESOLVED', ms, mistakes: r.mistakes, pay });
  }
  const ratio = maxScore ? score / maxScore : 0;
  let g = '—';
  if (list.length) {
    g = ratio >= 0.8 && mistakes === 0 && resolved === list.length ? 'S'
      : ratio >= 0.65 ? 'A' : ratio >= 0.45 ? 'B' : ratio >= 0.25 ? 'C' : 'D';
    if (early && g === 'S') g = 'A';  // standing down early never earns top marks
  }
  if (failed) g = 'F';
  const bonusPay = early || failed ? 0 : GRADE_BONUS[g] ?? 0;
  return {
    shiftNo, early, durationMs, total: list.length, resolved,
    avgResponseMs: resolved ? respSum / resolved : null,
    mistakes, damage: 0, bestStreak, score: Math.round(score), points: 0, xpBefore: 0, xpAfter: 0, ribbons: [], bounty: 0, honours: 0, failed, hullStart: 0, hullEnd: 0, repair: 0, repairKind: '', grade: g,
    basePay, bonusPay, pay: basePay + bonusPay, lines,
  };
}

/* ---- UI ----------------------------------------------------------------- */

let clockText: HTMLElement | null = null;
const mmss = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const secs = (ms: number) => `${Math.round(ms / 1000)} s`;

function paintClock(leftMs: number) {
  if (clockText) clockText.textContent = mmss(leftMs);
}

function flash() {
  const f = el('div', { class: 'screen-flash' });
  f.addEventListener('animationend', () => f.remove());
  document.body.append(f);
}

/**
 * Outgunned in a fight: every system trips. On shift the watch fails, exactly like a breached hull;
 * off shift the console just goes dark for a moment (the campaign keeps the engines down).
 */
export function shutdown(title: string, sub: string) {
  if (running) { fail(title, `${sub} · SHIFT FAILED`); return; }
  blackout(title, sub);
}

/** Hull gone: the console browns out and dies, with a breach klaxon. */
function blackout(title = 'HULL BREACH', sub = 'INTEGRITY 0% · SHIFT FAILED') {
  const overlay = el('div', { class: 'hull-blackout' }, [
    el('div', { class: 'hb-text' }, [
      el('span', { class: 'hb-title', textContent: title }),
      el('span', { class: 'hb-sub', textContent: sub }),
    ]),
  ]);
  document.body.classList.add('blackout');
  document.body.append(overlay);
  sfx.breach();
  window.setTimeout(() => {
    overlay.classList.add('fading');
    document.body.classList.remove('blackout');
    window.setTimeout(() => overlay.remove(), 600);
  }, BLACKOUT_MS);
}

/** Top-bar hull integrity meter. */
export function createHullMeter(): HTMLElement {
  const chip = el('div', { class: 'hull-meter', title: 'Ship integrity · carries over between shifts' });
  const bar = el('span', { class: 'hm-fill' });
  const val = el('span', { class: 'hm-val' });
  chip.append(el('span', { class: 'hm-label', textContent: 'INTEGRITY' }), el('span', { class: 'hm-bar' }, [bar]), val);
  // the fill slides (a transform, run by the compositor) rather than changing its width:
  // hull wear ticks many times a second during a fault, and a width change repainted the whole page
  let shown = '';
  const paint = () => {
    const h = career.hull;
    const text = `${h.toFixed(1)}%`;
    if (text === shown) return;
    shown = text;
    bar.style.transform = `translateX(${(h - 100).toFixed(1)}%)`;
    val.textContent = text;
    const level = h >= 70 ? 'ok' : h >= 35 ? 'warn' : 'danger';
    if (chip.dataset.level !== level) chip.dataset.level = level;
  };
  bus.on((e) => {
    if (e.type !== 'hull') return;
    paint();
    const delta = (e.value as { delta: number }).delta;
    // a visible jolt for real hits (not the slow wear ticks)
    if (delta <= -0.5 || delta >= 0.5) {
      chip.classList.remove('hit', 'heal');
      void chip.offsetWidth;
      chip.classList.add(delta < 0 ? 'hit' : 'heal');
    }
  });
  paint();
  return chip;
}

/** What the spacebar leaves alone: dialogs over the console (their own buttons take it), the boot screen, edit mode. */
const SPACE_BLOCKED = '.sv-overlay, .boot, .shift-report, .cm-overlay, .cp-ending, body.edit-layout';

/**
 * Top-bar START SHIFT / countdown button. Click twice to stand down early. Key: Space (always twice to end).
 * While something from the Dev Controls tab runs it reads END TRIGGER and stops that instead.
 */
export function createShiftButton(trigger: { active: () => boolean; end: () => void }): HTMLElement {
  const btn = el('button', { class: 'chip-btn shift-btn', type: 'button' });
  let confirmTimer: number | undefined;
  let confirming = false;
  const paint = () => {
    btn.classList.toggle('running', running);
    btn.classList.toggle('confirm', confirming);
    btn.classList.toggle('done', running && timeUp);
    const training = !running && trigger.active();
    btn.classList.toggle('training', training);
    if (training) {
      btn.innerHTML = `<span class="sh-icon">■</span> END TRIGGER${confirming ? '?' : ''}`;
      btn.title = confirming ? 'Click or press Space again to stop the training run' : 'Stop the training run (Space twice)';
      clockText = null;
    } else if (!running) {
      btn.innerHTML = '<span class="sh-icon">▶</span> START SHIFT';
      btn.title = 'Start a 5-minute watch: faults trigger on their own (Space)';
      clockText = null;
    } else if (confirming) {
      btn.innerHTML = '<span class="sh-icon">■</span> END SHIFT?';
      btn.title = `Click or press Space again to ${timeUp ? 'end the shift' : 'stand down early'}`;
      clockText = null;
    } else if (timeUp) {
      btn.innerHTML = '<span class="sh-icon">■</span> END SHIFT';
      btn.title = 'Watch complete · the ship sails on at full speed while you stay on · click to end the shift and file the report (Space twice)';
      clockText = null;
    } else {
      const st = currentStreak();
      btn.innerHTML = '<span class="sh-icon sh-rec">●</span> SHIFT <span class="sh-clock"></span>'
        + (st.count >= 2 ? ` <span class="sh-streak">${st.count}× CLEAN</span>` : '');
      btn.title = 'On watch · click to end the shift early (Space)';
      clockText = btn.querySelector('.sh-clock');
      paintClock(Math.max(0, SHIFT_MS - (performance.now() - startedAt)));
    }
  };
  const press = (byKey: boolean) => {
    if (failing) return;
    const training = !running && trigger.active();
    if (!running && !training) { startShift(); return; }
    // a training run or a completed watch ends on one click, but a stray spacebar should not end it
    if (!confirming && (byKey || !(training || timeUp))) {
      confirming = true;
      sfx.tick();
      paint();
      confirmTimer = window.setTimeout(() => { confirming = false; paint(); }, 3000);
      return;
    }
    window.clearTimeout(confirmTimer);
    confirming = false;
    if (training) { sfx.tick(); trigger.end(); paint(); return; }
    finish(!timeUp);
  };
  btn.addEventListener('click', () => press(false));

  // Capture phase, so a control last clicked with the mouse (it keeps the focus) does not take the key.
  // A control reached with Tab still does: Space is how it is pressed. (Not :focus-visible: browsers
  // turn it on for a mouse-focused control as soon as any key goes down.)
  let tabbing = false;
  let spaceHeld = false;
  window.addEventListener('pointerdown', () => { tabbing = false; }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') tabbing = true;
    if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!spaceHeld) {
      const target = e.target instanceof Element ? e.target : null;
      if (e.repeat || document.querySelector(SPACE_BLOCKED)) return;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      if (tabbing && target && target !== document.body) return;
    }
    e.preventDefault();   // no page scroll, no click on the focused button
    e.stopPropagation();
    if (spaceHeld) return;   // holding the key down is one press
    spaceHeld = true;
    press(true);
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !spaceHeld) return;
    spaceHeld = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener('blur', () => { spaceHeld = false; });
  bus.on((e) => {
    if (e.type === 'shift' || (!running && ['fault-started', 'fault-ended', 'horizon-drill', 'maneuver'].includes(e.type))) { confirming = false; window.clearTimeout(confirmTimer); paint(); }
    if (e.type === 'streak' && running && !confirming) paint();
  });
  paint();
  return btn;
}

/** Top-bar credit counter. */
export function createWalletChip(): HTMLElement {
  const chip = el('div', { class: 'wallet-chip', title: 'Credits · earned by trade, tribute and Directorate orders' });
  const val = el('span', { class: 'wl-val', textContent: formatCredits(wallet.get()) });
  chip.append(el('span', { class: 'wl-label', textContent: 'CREDITS' }), val);
  bus.on((e) => {
    if (e.type !== 'wallet') return;
    const prev = Number(val.dataset.n ?? wallet.get());
    const next = Number(e.value);
    val.textContent = formatCredits(next);
    val.dataset.n = String(next);
    if (next !== prev) {
      const pop = el('span', { class: `wl-pop ${next > prev ? 'up' : 'down'}`, textContent: `${next > prev ? '+' : '−'}${formatCredits(Math.abs(next - prev))}` });
      pop.addEventListener('animationend', () => pop.remove());
      chip.append(pop);
    }
  });
  val.dataset.n = String(wallet.get());
  return chip;
}

/** Report section: service points, progress to the next rank, and a promotion stamp. */
function serviceBox(r: Report): HTMLElement {
  const before = rankIndex(r.xpBefore), after = rankIndex(r.xpAfter);
  const next = RANKS[after + 1];
  const from = RANKS[after].xp;
  const pct = next ? Math.min(100, ((r.xpAfter - from) / (next.xp - from)) * 100) : 100;
  const fill = el('span', { class: 'sr-rank-fill' });
  fill.style.width = `${pct}%`;
  const box = el('div', { class: 'sr-service' }, [
    el('div', { class: 'sr-row' }, [
      el('span', { class: 'sr-k', textContent: `SERVICE POINTS${r.failed ? ' (halved)' : ''}` }),
      el('span', { class: 'sr-dots' }),
      el('span', { class: 'sr-v', textContent: `+${r.points.toLocaleString('en-US')}` }),
    ]),
    el('div', { class: 'sr-rank' }, [
      el('span', { class: 'sr-rank-name', textContent: RANKS[after].title }),
      el('span', { class: 'sr-rank-bar' }, [fill]),
      el('span', { class: 'sr-rank-next', textContent: next ? `${(next.xp - r.xpAfter).toLocaleString('en-US')} to ${next.title}` : 'highest clearance' }),
    ]),
  ]);
  // milestone ribbons: a strip of little ribbons, one per quarter passed
  if (r.ribbons.length) {
    box.append(el('div', { class: 'sr-ribbons' }, r.ribbons.map((b) => el('div', { class: 'sr-ribbon' }, [
      el('span', { class: `ribbon q${b.quarter}` }),
      el('span', { class: 'sr-ribbon-t', textContent: `${b.quarter * 25}% to ${titleCase(RANKS[b.rank + 1].title)}` }),
      el('span', { class: 'sr-ribbon-p', textContent: `+${formatCredits(b.pay)}` }),
    ]))));
  }
  if (after > before) {
    const faults: string[] = [];
    const tiles: string[] = [];
    for (let i = before + 1; i <= after; i++) {
      const u = unlocksAt(i);
      faults.push(...u.faults.map((n) => `${info(n).code} ${info(n).label}`));
      tiles.push(...u.tiles);
    }
    box.append(el('div', { class: 'sr-promo' }, [
      el('span', { class: 'sr-promo-stamp', textContent: 'PROMOTED' }),
      el('span', { class: 'sr-promo-rank', textContent: titleCase(RANKS[after].title) }),
      el('span', { class: 'sr-promo-note', textContent: [
        faults.length ? `Cleared for ${faults.join(', ')}` : '',
        tiles.length ? `${listTiles(tiles)} panel${tiles.length > 1 ? 's' : ''} unbolted` : '',
      ].filter(Boolean).join(' · ') || 'Full clearance.' }),
      el('span', { class: 'sr-promo-note', textContent: `Pay grade ×${RANKS[after].pay.toFixed(2)} · commission bounty +${formatCredits(r.bounty)} · the Captain will see you after this report` }),
    ]));
  }
  return box;
}

function showReport(r: Report) {
  const overlay = el('div', { class: 'shift-report' });
  const card = el('div', { class: 'sr-card', role: 'dialog', ariaLabel: 'End of shift report' } as any);
  const row = (k: string, v: string) => el('div', { class: 'sr-row' }, [el('span', { class: 'sr-k', textContent: k }), el('span', { class: 'sr-dots' }), el('span', { class: 'sr-v', textContent: v })]);

  card.append(
    el('div', { class: 'sr-head' }, [
      el('div', { class: 'sr-title', textContent: 'END OF SHIFT REPORT' }),
      el('div', { class: 'sr-sub', textContent: `ATLAS-VII · WATCH Nº ${String(r.shiftNo).padStart(3, '0')} · ${mmss(r.durationMs)}${r.failed ? ' · HULL BREACH — SHIFT FAILED' : r.early ? ' · STOOD DOWN EARLY' : ''}` }),
    ]),
    el('div', { class: `sr-grade g-${r.grade === '—' ? 'none' : r.grade}`, textContent: r.grade }),
    row('FAULTS HANDLED', `${r.resolved} / ${r.total}`),
    row('AVG RESPONSE', r.avgResponseMs == null ? '—' : secs(r.avgResponseMs)),
    row('MISTAKES', String(r.mistakes)),
    row('BEST CLEAN STREAK', r.bestStreak > 1 ? `${r.bestStreak}× (pay ×${streakMult(r.bestStreak).toFixed(2)})` : String(r.bestStreak)),
    row('HULL DAMAGE', `−${r.damage.toFixed(1)}%`),
    row(`HULL · ${r.repairKind}`, `${r.hullStart.toFixed(1)}% → ${r.hullEnd.toFixed(1)}%`),
  );
  if (r.failed) card.classList.add('failed');

  if (r.lines.length) {
    const log = el('div', { class: 'sr-log' });
    for (const l of r.lines) {
      log.append(el('div', { class: `sr-line ${l.outcome === 'RESOLVED' ? 'ok' : 'bad'} sev-${l.severity}` }, [
        el('span', { class: 'sr-code', textContent: l.code }),
        el('span', { class: 'sr-name', textContent: l.label }),
        el('span', { class: 'sr-meta', textContent: l.outcome === 'RESOLVED' ? `${secs(l.ms)} · ${l.mistakes} err` : 'UNRESOLVED' }),
        el('span', { class: 'sr-pay', textContent: l.pay ? `+${formatCredits(l.pay)}` : '—' }),
      ]));
    }
    card.append(log);
  } else {
    card.append(el('div', { class: 'sr-empty', textContent: 'No faults logged this watch.' }));
  }

  const extras = reportExtras?.();
  if (extras) card.append(extras);
  card.append(
    el('div', { class: 'sr-pay-box' }, [
      ...(FAULT_PAY ? [
        row(`FAULT PAY${RANKS[rankIndex(r.xpBefore)].pay > 1 ? ` (pay grade ×${RANKS[rankIndex(r.xpBefore)].pay.toFixed(2)})` : ''}`, formatCredits(r.basePay)),
        row(`GRADE BONUS${r.early || r.failed ? ' (forfeit)' : ''}`, formatCredits(r.bonusPay)),
        el('div', { class: 'sr-total' }, [el('span', { textContent: 'SHIFT PAY' }), el('span', { textContent: formatCredits(r.pay) })]),
      ] : [el('div', { class: 'sr-nopay', textContent: 'Watches draw no pay in Directorate service: trade, tribute and orders fill the purse.' })]),
      ...(r.honours ? [row(r.bounty ? 'BOUNTY & RIBBONS' : 'RIBBON PAY', `+${formatCredits(r.honours)}`)] : []),
      el('div', { class: 'sr-balance', textContent: `Balance ${formatCredits(wallet.get())}` }),
    ]),
  );

  card.append(serviceBox(r));

  const close = el('button', { class: 'sr-btn sr-close', type: 'button', textContent: 'CLOSE' });
  const again = el('button', { class: 'sr-btn sr-again', type: 'button', textContent: '▶ NEXT SHIFT' });
  const dismiss = () => { overlay.classList.add('closing'); window.setTimeout(() => overlay.remove(), 180); document.removeEventListener('keydown', onKey); };
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') dismiss(); };
  close.addEventListener('click', () => { sfx.tick(); dismiss(); });
  again.addEventListener('click', () => { dismiss(); startShift(); });
  document.addEventListener('keydown', onKey);
  card.append(el('div', { class: 'sr-actions' }, [close, again]));

  overlay.append(card);
  document.body.append(overlay);
  sfx.beep();
  window.setTimeout(() => sfx.clunk(), 450); // the grade stamp lands
  close.focus();
}
