/**
 * TAKEOFF and LANDING: the two procedures that begin and end a journey (manual II-5).
 * They are flown on the real controls like a fault's procedure, but they are not faults: nothing
 * breaks, they score nothing, and a mistake only costs the step it was made on.
 *
 * Takeoff, from a console that is shut down (cabin.ts, shutDownConsole):
 *          crank IGNITION to START → LIFE SUPP on → SHIELDS on → RF GAIN ≥ 50 (the tower's channel) → MIX 40–60 → MAIN ≥ 70 → FLIGHT MODE = LAUNCH → hold BOOST 3 s
 *          → MAIN ≤ 40 → FLIGHT MODE = CRUISE.
 * Landing: MAIN ≤ 20 → FLIGHT MODE = REENTRY → RCS ≥ 60 → FLIGHT MODE = LANDING, hands off the
 *          levers for DOWN 3…0 → RCS ≤ 30 → IGNITION to OFF
 *          → everything else off by hand: levers and knobs to 0, keys released, switches down (leftOn).
 *
 * campaign.ts decides when one is due and what it does to the voyage; helm.ts is its tab. On the
 * bus: 'maneuver', source = which one, value = started | step | mistake | done |
 * drilled (done, but only for training) | aborted.
 */
import { bus } from './utils';
import { persist } from './persist';
import { sfx } from './sfx';
import { controlPositions, controlValues, controls } from './widgets';

export type Maneuver = 'takeoff' | 'landing';
export const MANEUVER_STEPS: Record<Maneuver, number> = { takeoff: 10, landing: 7 };
const MODES = ['LAUNCH', 'ORBIT', 'CRUISE', 'REENTRY', 'LANDING'];
const COUNT = 3;               // seconds of BOOST at takeoff, and of hands off at touchdown
const THRUST = 70, EASED = 40; // MAIN to lift off, and to level out
const MIX = [40, 60];          // fuel mix for the burn; it also keeps her wings level once she is up
const TOWER = 50;              // RF GAIN to hear the tower
const CUT = 20;                // MAIN to come down
const BRAKE = 60, RELAXED = 30;// RCS to brake the descent, and once she is down

const input = {
  main: persist.get('lever:MAIN', 0),
  rcs: persist.get('lever:RCS', 20),
  mix: persist.get('lever:MIX', 50),
  mode: MODES[persist.get('radio:FLIGHT MODE', 2)] ?? 'CRUISE',
};

interface Run { kind: Maneuver; training: boolean; mistakes: number; lit: boolean; done: boolean; count: number; mode: string /* the last flight mode she accepted */ }
let run: Run | null = null;
let countTimer: number | undefined;
let sayTimer: number | undefined;
let shown = '';
let saying = false;            // a mistake is on the STATUS line for a moment
let setting = false;           // the procedure itself is moving a control
let relighting = false;        // ...and is about to turn the ignition back on

export const isManeuvering = () => run !== null;

const mixed = () => input.mix >= MIX[0] && input.mix <= MIX[1];
const switchedOn = (name: string) => Boolean(controlValues.get(`tog:${name}`)?.());
const tuningBolted = () => document.querySelector('.tile[data-tile-id="TUNING"].restricted') !== null;
const towerHeard = () => tuningBolted() || (controlPositions.get('knob:RF GAIN')?.() ?? 0) >= TOWER;
/** Everything a takeoff needs before LAUNCH, in order; the first one missing is the step due. */
const PREFLIGHT: ((r: Run) => boolean)[] = [
  (r) => r.lit,
  () => switchedOn('LIFE SUPP'),
  () => switchedOn('SHIELDS'),
  towerHeard,
  mixed,
  () => input.main >= THRUST,
];
const LAUNCH_STEP = PREFLIGHT.length;   // then BOOST, EASE OFF and CRUISE
const readyToLaunch = (r: Run) => PREFLIGHT.every((ok) => ok(r));
/** Is the ship standing on the ground, as far as the procedure goes? null when none is being flown. */
export function onGround(): boolean | null {
  if (!run) return null;
  return run.kind === 'takeoff' ? !run.done && !run.count : run.done;
}
/** An officer is flying her (campaign.ts): the same peace and quiet as when you do. */
let crewHasIt = false;
export const setCrewFlying = (on: boolean) => { crewHasIt = on; };
export const isBeingFlown = () => run !== null || crewHasIt;

/** Which step is due (from 0), read off the controls themselves, so a lever pulled back undoes its step. */
function step(r: Run): number {
  if (r.kind === 'takeoff') {
    if (r.done) return input.main > EASED ? LAUNCH_STEP + 2 : LAUNCH_STEP + 3;
    const missing = PREFLIGHT.findIndex((ok) => !ok(r));
    return missing >= 0 ? missing : input.mode !== 'LAUNCH' ? LAUNCH_STEP : LAUNCH_STEP + 1;
  }
  if (!r.done) return r.count ? 3 : input.main > CUT ? 0 : input.mode !== 'REENTRY' ? 1 : input.rcs < BRAKE ? 2 : 3;
  return input.rcs > RELAXED ? 4 : controlValues.get('ign:IGNITION')?.() ? 5 : 6;
}
/**
 * What still has to be turned off to leave the ship shut down, by name. Not asked for: the radar and
 * planetary screens (their own power), the selectors (one key is always in) and knobs behind a bolted plate.
 */
function leftOn(): string[] {
  const left: string[] = [];
  const name = (key: string) => key.slice(key.indexOf(':') + 1);
  const bolted = tuningBolted();
  controlPositions.forEach((get, key) => {
    if (key.startsWith('radio:') || (bolted && key.startsWith('knob:'))) return;
    // FINE TUNE has its 0 in the middle, with a detent but no stop to rest against
    if (Math.abs(get()) > (key === 'knob:FINE TUNE' ? 2.5 : 0.5)) left.push(name(key));
  });
  controlValues.forEach((get, key) => { if (!key.endsWith(':on') && get()) left.push(name(key)); });
  return left;
}
const LABELS: Record<Maneuver, string[]> = {
  takeoff: ['IGNITION', 'LIFE SUPP', 'SHIELDS', 'RF GAIN', 'FUEL MIX', 'THROTTLE', 'LAUNCH', 'BOOST', 'EASE OFF', 'CRUISE'],
  landing: ['CUT MAIN', 'REENTRY', 'BRAKE', 'LANDING', 'EASE RCS', 'IGNITION OFF', 'SHUT DOWN'],
};
const shuttingDown = (r: Run) => r.kind === 'landing' && step(r) === 6;
function label(r: Run): string {
  if (r.count) return `${r.kind === 'takeoff' ? 'BURN' : 'DOWN'} ${r.count}`;
  return LABELS[r.kind][step(r)] + (shuttingDown(r) ? ` ${leftOn().length}` : '');   // how many to go
}

/** The procedure being flown right now, or null. */
export function currentManeuver(): { kind: Maneuver; training: boolean; step: number; label: string; mistakes: number; left: string[] /* still to be turned off, on the last step of a landing */ } | null {
  return run && { kind: run.kind, training: run.training, step: step(run), label: label(run), mistakes: run.mistakes, left: shuttingDown(run) ? leftOn() : [] };
}

const tell = (kind: Maneuver, value: string) => bus.emit({ type: 'maneuver', source: kind, value });
const status = (text: string | null) => bus.emit({ type: 'status', source: 'maneuver', value: text });
function show() {
  if (!run || saying) return;
  const text = label(run);
  if (text === shown) return;
  shown = text;
  status(text);
  tell(run.kind, 'step');
}
function set(key: string, v: number) {
  setting = true;
  try { controls.get(key)?.(v); } finally { setting = false; }
}
function stopCount() { window.clearInterval(countTimer); if (run) run.count = 0; }

function mistake(reason: string) {
  if (!run) return;
  stopCount();
  run.mistakes++;
  sfx.warn();
  shown = '';
  saying = true;
  status(reason);
  tell(run.kind, 'mistake');
  window.clearTimeout(sayTimer);
  sayTimer = window.setTimeout(() => { saying = false; show(); }, 1200);
}
/** A flight mode picked out of turn: she refuses it and goes back to the one before. */
function refuse(reason: string) {
  mistake(reason);
  window.setTimeout(() => { if (run) { set('radio:FLIGHT MODE', MODES.indexOf(run.mode)); show(); } }, 250);
}
/** Touchdown broken off: she goes back to the descent, and LANDING has to be picked again. */
function bounce(r: Run, reason = 'BOUNCED') { r.mode = 'REENTRY'; refuse(reason); }
function countDown() {
  if (!run) return;
  run.count = COUNT;
  sfx.beep();
  show();
  window.clearInterval(countTimer);
  countTimer = window.setInterval(() => {
    if (!run) return;
    if (--run.count > 0) sfx.beep();
    else { stopCount(); run.done = true; sfx.clunk(); }
    show();
  }, 1000);
}

/** Begin one: the controls go to where the ship would have them, and the procedure takes it from there. */
export function startManeuver(kind: Maneuver, training = false) {
  abortManeuver();
  if (kind === 'takeoff') {
    set('ign:IGNITION', 0);        // OFF, like everything else (helm.ts shuts the console down first)
    set('lever:MAIN', 0);
    set('lever:MIX', 0);
    set('radio:FLIGHT MODE', 4);   // LANDING: how she was left
  } else {
    set('ign:IGNITION', 2);        // ON
    set('lever:MAIN', 45);
    set('lever:RCS', 20);
    set('radio:FLIGHT MODE', 2);   // CRUISE
  }
  run = { kind, training, mistakes: 0, lit: false, done: false, count: 0, mode: input.mode };
  shown = '';
  saying = relighting = false;
  tell(kind, 'started');
  show();
}
function finish(how: 'done' | 'aborted') {
  if (!run) return;
  const r = run;
  stopCount();
  window.clearTimeout(sayTimer);
  saying = false;
  run = null;
  if (how === 'done') {
    sfx.resolved(r.mistakes === 0);
    status(r.kind === 'takeoff' ? 'AIRBORNE' : 'LANDED');
    sayTimer = window.setTimeout(() => status(null), 2500);
  } else status(null);
  tell(r.kind, how === 'done' && r.training ? 'drilled' : how);
}
export const abortManeuver = () => finish('aborted');
/** On the ground: down to the last control turned off, the landing is over. */
function settle(r: Run) {
  if (shuttingDown(r) && !leftOn().length) finish('done');
  else show();
}

bus.on((e) => {
  if (e.type === 'lever' && e.source === 'MAIN') input.main = Number(e.value);
  if (e.type === 'lever' && e.source === 'MIX') input.mix = Number(e.value);
  if (e.type === 'lever' && e.source === 'RCS') input.rcs = Number(e.value);
  if (e.type === 'radio' && e.source === 'FLIGHT MODE') input.mode = String(e.value);
  if (!run) return;
  // the lights go out, or a training fault takes the console over: called off
  if ((e.type === 'shift' && (e.value === 'ended' || (e.value === 'started' && run.training))) || e.type === 'fault-started' || (e.type === 'horizon-drill' && e.value)) { abortManeuver(); return; }
  // a fault cleared just before may still wipe the STATUS line
  if (e.type === 'status' && e.source === 'fault') { shown = ''; queueMicrotask(show); return; }
  if (setting) return;
  const r = run;
  if (r.kind === 'landing' && r.done && !relighting && (['lever', 'knob', 'toggle', 'button'].includes(e.type) || (e.type === 'ignition' && (e.source !== 'IGNITION' || e.value === 'ON')))) { settle(r); return; }

  if (e.type === 'lever' && ['MAIN', 'RCS', 'MIX'].includes(e.source)) {
    if (r.count && r.kind === 'landing' && e.source !== 'MIX') { bounce(r); return; }
    if (r.count && r.kind === 'takeoff' && !readyToLaunch(r)) { mistake('BURN CUT'); return; }
    show();
  }
  if (r.kind === 'takeoff' && !r.done && ((e.type === 'toggle' && ['LIFE SUPP', 'SHIELDS'].includes(e.source)) || (e.type === 'knob' && e.source === 'RF GAIN'))) {
    if (r.count && !readyToLaunch(r)) { mistake('BURN CUT'); return; }
    show();
  }
  if (e.type === 'radio' && e.source === 'FLIGHT MODE') {
    const mode = input.mode;
    if (r.kind === 'takeoff') {
      if (r.done && mode === 'CRUISE') { if (input.main <= EASED) finish('done'); else refuse('TOO FAST'); return; }
      if (r.done || mode !== 'LAUNCH') { refuse('WRONG MODE'); return; }
      if (!readyToLaunch(r)) { refuse('TOO SOON'); return; }
    } else {
      if (r.count) r.mode = 'REENTRY';   // touchdown broken off: back to the descent
      if (r.done || r.count || (mode !== 'REENTRY' && mode !== 'LANDING')) { refuse('WRONG MODE'); return; }
      if (mode === 'LANDING' && r.mode !== 'REENTRY') { refuse('TOO SOON'); return; }
      if (input.main > CUT || (mode === 'LANDING' && input.rcs < BRAKE)) { refuse('TOO FAST'); return; }
      if (mode === 'LANDING') { r.mode = mode; countDown(); return; }
    }
    r.mode = mode;
    show();
  }
  if (e.type === 'button' && e.source === 'BOOST') {
    if (r.kind === 'takeoff' && !r.done) {
      if (!e.value) { if (r.count) mistake('BURN CUT'); }
      else if (step(r) === LAUNCH_STEP + 1) countDown();
      else mistake('TOO SOON');
    } else if (r.kind === 'landing' && !r.done && e.value) {
      if (r.count) bounce(r); else mistake('NO BOOST');
    }
  }
  if (e.type === 'ignition' && e.source === 'IGNITION' && !relighting) {
    if (r.kind === 'takeoff') {
      if (e.value === 'START') r.lit = true;
      else if (e.value !== 'ON' && !r.done) { if (r.count) mistake('BURN CUT'); r.lit = false; }
      show();
    } else if (e.value === 'ACC' || e.value === 'OFF') {
      if (r.done && input.rcs <= RELAXED) { settle(r); return; }
      // the manual's "never": the engines go straight back on
      if (r.done) mistake('EASE RCS');
      else if (r.count) bounce(r, 'ENGINES OUT');
      else mistake('ENGINES OUT');
      relighting = true;
      window.setTimeout(() => { if (run) set('ign:IGNITION', 2); relighting = false; }, 400);
    }
  }
});
