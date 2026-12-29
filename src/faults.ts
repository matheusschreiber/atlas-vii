/**
 * Fault controller: turns guidebook procedures into real game logic.
 * One fault runs at a time. Each fault is a small state machine fed by
 * the real controls (via the bus). Mistakes escalate the fault; three
 * mistakes make it CRITICAL (console alarm) until it is solved.
 *
 * Sawtooth (manual II-1):
 *   MIX < 30 → AUTOPILOT on → hold three clean cycles. Never touch MAIN.
 *
 * Flatline (manual II-2):
 *   BAND = SATCOM → DECODE → RELAY → relink countdown (10 s). If the link
 *   does not come back, key this shift's relink code (watch orders, orders.ts) and press SEND.
 *
 * Hull strike (manual II-3, critical, six steps, in order):
 *   SHIELDS on → MAIN to 0 → PRIORITY on → hold BOOST 3 s (debris clears)
 *   → RCS ≥ 50 → TRACK on and keep still for a 5 s hull scan.
 *   Never CLOAK (drops the shields). 15 s without progress = hull damage.
 *
 * Growing oscillation (manual II-4, critical, six steps, in order):
 *   NARROW on (clears static) → AUX to 0 → FINE TUNE onto the hidden
 *   resonance (wave narrows) → GRAV GEN off, wait DAMP 3…0 → GRAV GEN on
 *   → FLIGHT MODE = ORBIT. MAIN / BOOST feed the swing. 15 s idle = mistake.
 *
 * Slow drift (manual II-5, caution, three steps, in order):
 *   IGNITION → ACC → crank AUX IGNITION to START, hands off for RECAL 3…0
 *   → IGNITION → ON. Cranking the main key or the line bottoming out = mistake.
 *
 * Carrier slip (manual II-9, caution, read on the SIGNAL module):
 *   FINE TUNE until FREQUENCY is back on 118.500 → RF GAIN until SIGNAL % is
 *   80 or more (too much gain drowns it again) → TRACK, LOCK 3…0.
 *   TRACK too early, or losing the signal while it locks = mistake.
 *
 * Gravity well (manual II-10, critical, flown on the PLANETARY VIEW):
 *   page the planets until the sinking orbit shows → FLIGHT MODE = ORBIT →
 *   MAIN ≥ 50 → BOOST three times, each while the ship crosses the burn window
 *   (it swaps sides after every good burn) → FLIGHT MODE = CRUISE.
 *   A burn off the window or unseen, REENTRY, LAND, or sinking into the air = mistake.
 */
import { bus } from './utils';
import { persist } from './persist';
import { sfx } from './sfx';
import { controlValues, controls } from './widgets';
import { orders } from './orders';

export type Pattern = 'sawtooth' | 'flatline' | 'spikes' | 'oscillation' | 'drift' | 'overheat' | 'radiation' | 'collision' | 'carrier' | 'gravity';

/** Read by the signal trace every sample. */
export const traceFault = {
  pattern: null as Pattern | null,
  strength: 0,   // 0 = nominal trace, 1 = full pattern (the chart eases toward it)
  amp: 0.46,     // sawtooth: tooth height (fraction of screen)
  period: 15,    // sawtooth: samples per tooth
  level: 0.38,   // flatline: height of the dead line
  noise: 0,      // oscillation: static laid over the wave
};
/** Core heat, shared with the telemetry sim in main.ts (an emergency, not a trace pattern). */
export const core = {
  temp: 42,      // written by the sim every tick
  heat: 0,       // extra degrees added to the core's target temperature
  slow: false,   // while true the core heats/cools slowly enough to watch
};

/** Collision contact drawn by the radar (bearing in degrees clockwise from the top, range 0..1). */
export const radarThreat = { active: false, bearing: 0, range: 1, locked: false, label: '' };

/** The planets of the PLANETARY VIEW, in the order its ‹ › keys page through them. */
export const GLOBE_PLANETS = ['EARTH', 'MARS', 'LUNA', 'JUPITER'] as const;
/** The ship caught in a planet's gravity, drawn by the PLANETARY VIEW (II-10). Angles in degrees: 0 right, 90 front, 180 left. */
export const gravityWell = {
  active: false,
  planet: 0,       // the one holding her (index into GLOBE_PLANETS)
  alt: 1,          // 1 = a safe orbit, 0 = in the atmosphere
  window: 0,       // middle of the burn window
  half: 28,        // and how far it reaches either side
  free: false,     // burns done: she can break away
  phase: 0,        // where the ship was at `at` (performance.now()), and how fast she goes round
  at: 0,
  speed: 0,        // degrees per ms
};
/** Where the ship is on her orbit right now. */
export const wellAngle = (now: number) => (((gravityWell.phase + (now - gravityWell.at) * gravityWell.speed) % 360) + 360) % 360;

/** True while any fault or emergency is running. */
export const isFaultActive = () => active.size > 0;
/** Names of the faults running right now, oldest first. */
export const activeFaults = (): Pattern[] => [...active.keys()];

/* Spikes are event-driven: the controller emits 'impact' (value = spike
   height) and the chart draws one burst per impact. */

type BusEvt = { type: string; source: string; value?: unknown };

interface Fault {
  name: Pattern;
  start(): void;
  stop(): void;
  label(): string | null;
  onEvent(e: BusEvt): void;
  onEscalate(): void;
}

const MAX_ESCALATION = 3;
const BANDS = ['VHF', 'UHF', 'HF', 'SATCOM'];

/* Current control positions, so a fault can start in the right stage. */
const inputs = {
  mix: persist.get('lever:MIX', 50),
  band: BANDS[persist.get('radio:BAND', 1)] ?? 'UHF',
  decode: persist.get('btn:DECODE', false),
  relay: persist.get('btn:RELAY', false),
  shields: persist.get('tog:SHIELDS', true),
  main: persist.get('lever:MAIN', 0),
  priority: persist.get('btn:PRIORITY', false),
  rcs: persist.get('lever:RCS', 20),
  track: persist.get('btn:TRACK', false),
  narrow: persist.get('btn:NARROW', false),
  aux: persist.get('lever:AUX', 0),
  fine: persist.get('knob:FINE TUNE', 0),
  grav: persist.get('tog:GRAV GEN', true),
  ign: (['OFF', 'ACC', 'ON', 'ON'] as const)[persist.get('ign:IGNITION', 0)] as string,
  auxIgn: (['OFF', 'ACC', 'ON', 'ON'] as const)[persist.get('ign:AUX IGNITION', 0)] as string,
  lifeSupp: persist.get('tog:LIFE SUPP', true),
  abort: persist.get('btn:ABORT', false),
  rfGain: persist.get('knob:RF GAIN', 62),
  radar: persist.get('radar:on', true),
  scan: persist.get('btn:SCAN', false),
  autopilot: persist.get('btn:AUTOPILOT', false),
  globe: persist.get('globe:on', true),
  planet: persist.get('globe:planet', 0),
  flight: ['LAUNCH', 'ORBIT', 'CRUISE', 'REENTRY', 'DOCK'][persist.get('radio:FLIGHT MODE', 2)] ?? 'CRUISE',
};

/** Trace faults all draw on the one signal trace, so only one runs at a time. */
const TRACE: Pattern[] = ['sawtooth', 'flatline', 'spikes', 'oscillation', 'drift'];
interface Run { fault: Fault; escalation: number; startedAt: number; mistakes: number }
const active = new Map<Pattern, Run>();
let alarmOn = false;
let alarmTimer: number | undefined;
let statusTimer: number | undefined;

/* ---- shared feedback --------------------------------------------------- */

/** What one fault's procedure uses to talk to the controller. */
function ctxFor(name: Pattern) {
  return {
    lvl: () => active.get(name)?.escalation ?? 0,
    escalate: (reason: string) => escalate(name, reason),
    end: (how: 'resolved' | 'cancelled') => end(name, how),
    label: () => faults[name].label(),
  };
}

function stageLabel(): string | null {
  // Progress stays readable even when critical; the console alarm shows that.
  // With two faults running, the newest one owns the display.
  const runs = [...active.values()];
  return runs.length ? runs[runs.length - 1].fault.label() : null;
}

/** Message on the STATUS line of the CREW WATCH screen; null restores the normal reading. */
function status(text: string | null, revertMs?: number) {
  window.clearTimeout(statusTimer);
  bus.emit({ type: 'status', source: 'fault', value: text });
  if (revertMs) statusTimer = window.setTimeout(() => bus.emit({ type: 'status', source: 'fault', value: stageLabel() }), revertMs);
}

/** The console alarm sounds while any running fault is CRITICAL. */
function updateAlarm() {
  const on = [...active.values()].some((r) => r.escalation >= MAX_ESCALATION);
  if (on === alarmOn) return;
  alarmOn = on;
  window.clearInterval(alarmTimer);
  alarmTimer = undefined;
  if (on) alarmTimer = window.setInterval(() => sfx.warn(), 2400);
  bus.emit({ type: 'alarm', source: 'fault', value: on });
}

function escalate(name: Pattern, reason: string) {
  const run = active.get(name);
  if (!run) return;
  run.escalation = Math.min(MAX_ESCALATION, run.escalation + 1);
  run.mistakes++;
  run.fault.onEscalate();
  sfx.warn();
  bus.emit({ type: 'fault-escalated', source: name, value: run.escalation });
  if (run.escalation >= MAX_ESCALATION) {
    updateAlarm();
    status(`${reason}`, 900);
    window.setTimeout(() => { if (active.has(name)) status('CRITICAL', 1200); }, 900);
  } else {
    status(reason, 1200);
  }
}

/** Start a fault. Exclusive (training) cancels whatever else is running. */
function begin(f: Fault, exclusive: boolean) {
  if (exclusive) for (const n of [...active.keys()]) end(n, 'cancelled');
  else if (active.has(f.name)) end(f.name, 'cancelled');
  active.set(f.name, { fault: f, escalation: 0, startedAt: performance.now(), mistakes: 0 });
  if (TRACE.includes(f.name)) traceFault.pattern = f.name;
  bus.emit({ type: 'fault-started', source: f.name });   // before start(): listeners then see its first status
  f.start();
}

function end(name: Pattern, how: 'resolved' | 'cancelled') {
  const run = active.get(name);
  if (!run) return;
  run.fault.stop();
  active.delete(name);
  if (TRACE.includes(name)) traceFault.strength = 0;   // pattern is kept so the chart can fade it out
  updateAlarm();
  persist.set(`fault:${name}`, false);
  if (how === 'resolved') {
    sfx.resolved(run.mistakes === 0);
    bus.emit({ type: 'fault-resolved', source: name, value: { ms: performance.now() - run.startedAt, mistakes: run.mistakes } });
    if (active.size) {
      status('CLEARED', 1500);   // then back to the fault still running
    } else {
      status('NOMINAL');
      statusTimer = window.setTimeout(() => status(null), 2500);
    }
  } else {
    status(stageLabel());
  }
  bus.emit({ type: 'fault-ended', source: name, value: how });
}

/** Start a fault (used by shifts, which only call it when none is running). */
export function startFault(name: Pattern) {
  const f = faults[name];
  if (f) begin(f, false);
}

/** Cancel every running fault. */
export function cancelAllFaults() {
  for (const n of [...active.keys()]) end(n, 'cancelled');
}

/* ---- II-1 sawtooth ----------------------------------------------------- */

const sawtooth: Fault = (() => {
  const ctx = ctxFor('sawtooth');
  type Stage = 'active' | 'damped' | 'stabilizing';
  const MIX_LIMIT = 30;
  const CYCLE_MS = 2500;
  const CYCLES = 3;
  let stage: Stage = 'active';
  let holdStart = 0;
  let holdShown = 0;
  let holdTimer: number | undefined;
  let lastMainStrike = 0;

  const apply = () => {
    traceFault.strength = stage === 'stabilizing' ? 0 : 1;
    const worse = 1 + ctx.lvl() * 0.3;
    traceFault.amp = Math.min(0.68, 0.46 * (stage === 'active' ? 1 : 0.5) * worse);
    traceFault.period = Math.max(6, Math.round(15 / (1 + ctx.lvl() * 0.35)));
  };

  const setStage = (next: Stage) => {
    stage = next;
    window.clearInterval(holdTimer);
    if (stage === 'stabilizing') {
      holdStart = performance.now();
      holdShown = 0;
      holdTimer = window.setInterval(() => {
        const n = Math.floor((performance.now() - holdStart) / CYCLE_MS);
        if (n === holdShown) return;
        holdShown = n;
        if (n >= CYCLES) { ctx.end('resolved'); return; }
        sfx.beep();
        status(ctx.label());
      }, 200);
    }
    apply();
    status(ctx.label());
  };

  const relapse = (reason: string) => {
    setStage(inputs.mix < MIX_LIMIT ? 'damped' : 'active');
    ctx.escalate(reason);
  };

  return {
    name: 'sawtooth',
    start: () => setStage(inputs.mix < MIX_LIMIT ? 'damped' : 'active'),
    stop: () => window.clearInterval(holdTimer),
    label: () => (stage === 'active' ? 'PRESSURE' : stage === 'damped' ? 'MIX OK' : `HOLD ${Math.min(CYCLES, holdShown)}/${CYCLES}`),
    onEscalate: apply,
    onEvent(e) {
      if (e.type === 'lever' && e.source === 'MIX') {
        if (stage === 'active' && inputs.mix < MIX_LIMIT) { sfx.beep(); setStage('damped'); }
        else if (stage === 'damped' && inputs.mix >= MIX_LIMIT) setStage('active');
        else if (stage === 'stabilizing' && inputs.mix >= MIX_LIMIT) relapse('MIX HIGH');
      }
      if (e.type === 'lever' && e.source === 'MAIN') {
        const now = performance.now();
        if (now - lastMainStrike < 1500) return; // one drag = one strike
        lastMainStrike = now;
        if (stage === 'stabilizing') relapse('THROTTLE');
        else ctx.escalate('THROTTLE');
      }
      if (e.type === 'button' && e.source === 'AUTOPILOT') {
        const on = Boolean(e.value);
        if (on && stage === 'damped') setStage('stabilizing');
        else if (on && stage === 'active') ctx.escalate('AP FIGHT');
        else if (!on && stage === 'stabilizing') relapse('AP EARLY');
      }
    },
  };
})();

/* ---- II-2 flatline ----------------------------------------------------- */

const flatline: Fault = (() => {
  const ctx = ctxFor('flatline');
  type Stage = 'dropout' | 'band' | 'decoded' | 'relink' | 'nolink';
  const RELINK_MS = 10000;
  let stage: Stage = 'dropout';
  let relinkStart = 0;
  let relinkShown = 0;
  let relinkTimer: number | undefined;

  const apply = () => {
    traceFault.strength = 1;
    // Each mistake drops the dead line lower.
    traceFault.level = Math.max(0.1, 0.38 - ctx.lvl() * 0.09);
  };

  const setStage = (next: Stage) => {
    stage = next;
    window.clearInterval(relinkTimer);
    if (stage === 'relink') {
      // The relay does not always get through: that is what the code is for.
      const succeeds = Math.random() < Math.max(0.15, 0.5 - ctx.lvl() * 0.12);
      const succeedAt = 2500 + Math.random() * 5000;
      relinkStart = performance.now();
      relinkShown = 0;
      relinkTimer = window.setInterval(() => {
        const t = performance.now() - relinkStart;
        if (succeeds && t >= succeedAt) { ctx.end('resolved'); return; }
        if (t >= RELINK_MS) { sfx.warn(); setStage('nolink'); return; }
        const sec = Math.floor(t / 1000);
        if (sec !== relinkShown) {
          relinkShown = sec;
          sfx.tick();
          status(ctx.label());
        }
      }, 100);
    }
    apply();
    status(ctx.label());
  };

  const fallBack = (to: Stage, reason: string) => {
    setStage(to);
    ctx.escalate(reason);
  };

  return {
    name: 'flatline',
    start() {
      bus.emit({ type: 'signal', source: 'flatline', value: 0 });
      setStage(inputs.band === 'SATCOM' ? 'band' : 'dropout');
    },
    stop() {
      window.clearInterval(relinkTimer);
      bus.emit({ type: 'signal', source: 'flatline', value: null });
    },
    label() {
      switch (stage) {
        case 'dropout': return 'NO SIGNAL';
        case 'band': return 'SATCOM';
        case 'decoded': return 'DECODED';
        case 'relink': return `RELINK ${Math.max(0, 10 - relinkShown)}`;
        case 'nolink': return 'NO LINK';
      }
    },
    onEscalate: apply,
    onEvent(e) {
      if (e.type === 'radio' && e.source === 'BAND') {
        const satcom = e.value === 'SATCOM';
        if (satcom && stage === 'dropout') { sfx.beep(); setStage('band'); }
        else if (!satcom && stage !== 'dropout') fallBack('dropout', 'BAND LOST');
      }
      if (e.type === 'button' && e.source === 'DECODE') {
        const on = Boolean(e.value);
        if (on && stage === 'band') { sfx.beep(); setStage('decoded'); }
        else if (on && stage === 'dropout') ctx.escalate('NO BAND');
        else if (!on && (stage === 'decoded' || stage === 'relink' || stage === 'nolink')) fallBack('band', 'DECODE OFF');
      }
      if (e.type === 'button' && e.source === 'RELAY') {
        const on = Boolean(e.value);
        if (on && stage === 'decoded') setStage('relink');
        else if (on && (stage === 'dropout' || stage === 'band')) ctx.escalate('RELAY ERR'); // DECODE first
        else if (!on && (stage === 'relink' || stage === 'nolink')) fallBack('decoded', 'RELAY OFF');
      }
      if (e.type === 'keypad-send') {
        const code = String(e.value ?? '');
        if (stage === 'nolink') {
          if (code === orders.code()) ctx.end('resolved'); // this shift's relink code (watch orders)
          else ctx.escalate('CODE ERR');
        } else if (stage === 'relink') {
          ctx.escalate('WAIT'); // the manual says: only once the countdown has run out
        }
      }
    },
  };
})();

/* ---- II-3 hull strike (critical) -------------------------------------- */

const spikes: Fault = (() => {
  const ctx = ctxFor('spikes');
  // stage = number of completed steps (0..6)
  const MAIN_IDLE = 5;
  const RCS_MIN = 50;
  const BOOST_MS = 3000;
  const SCAN_MS = 5000;
  const DAMAGE_MS = 15000;
  const LABELS = ['BREACH', 'SHIELDS', 'MAIN 0', 'PRIORITY', 'CLEAR', 'RCS OK'];

  let stage = 0;
  let boostStart = 0;
  let boostShown = -1;
  let scanStart = 0;
  let scanShown = -1;
  let lastProgress = 0;
  let lastMainStrike = 0;
  let impactTimer: number | undefined;
  let tickTimer: number | undefined;
  let cloakDrop = false;

  /** Steps that are just "a control is in the right place". */
  const satisfied = (s: number) =>
    (s === 0 && inputs.shields) ||
    (s === 1 && inputs.main <= MAIN_IDLE) ||
    (s === 2 && inputs.priority) ||
    (s === 4 && inputs.rcs >= RCS_MIN);

  const apply = () => {
    traceFault.strength = stage < 4 ? 1 : 0; // debris cleared → spikes stop
    bus.emit({ type: 'hull-alert', source: 'spikes', value: stage < 4 });
  };

  const scheduleImpact = () => {
    window.clearTimeout(impactTimer);
    if (stage >= 4) return;
    const wait = (2200 + Math.random() * 1800) / (1 + ctx.lvl() * 0.3);
    impactTimer = window.setTimeout(() => {
      bus.emit({ type: 'impact', source: 'spikes', value: Math.min(0.97, 0.82 + ctx.lvl() * 0.05) });
      scheduleImpact();
    }, wait);
  };

  const goTo = (next: number) => {
    const advanced = next > stage;
    stage = next;
    while (stage < 6 && satisfied(stage)) stage++; // already-correct controls count
    if (advanced) lastProgress = performance.now();
    boostShown = -1;
    scanShown = -1;
    apply();
    scheduleImpact();
    status(ctx.label());
  };

  const fallBack = (to: number, reason: string) => {
    lastProgress = performance.now();
    goTo(to);
    ctx.escalate(reason);
  };

  const tick = () => {
    const now = performance.now();
    // Boost held?
    if (boostStart && stage === 3) {
      const n = Math.floor((now - boostStart) / 1000);
      if (now - boostStart >= BOOST_MS) {
        boostStart = 0;
        sfx.beep();
        goTo(4);
        return;
      }
      if (n !== boostShown) { boostShown = n; sfx.tick(); status(ctx.label()); }
    }
    // Hull scan running?
    if (scanStart && stage === 5) {
      const n = Math.floor((now - scanStart) / 1000);
      if (now - scanStart >= SCAN_MS) { scanStart = 0; ctx.end('resolved'); return; }
      if (n !== scanShown) { scanShown = n; sfx.tick(); status(ctx.label()); }
    }
    // Hull damage while the debris is still hitting us.
    if (stage < 4 && now - lastProgress > DAMAGE_MS) {
      lastProgress = now;
      ctx.escalate('HULL DMG');
    }
  };

  return {
    name: 'spikes',
    start() {
      stage = 0;
      boostStart = 0;
      scanStart = 0;
      lastProgress = performance.now();
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 100);
      goTo(0);
      // first strike right away
      bus.emit({ type: 'impact', source: 'spikes', value: 0.85 });
    },
    stop() {
      window.clearInterval(tickTimer);
      window.clearTimeout(impactTimer);
      bus.emit({ type: 'hull-alert', source: 'spikes', value: false });
    },
    label() {
      if (stage === 3 && boostStart) return `BOOST ${Math.max(0, boostShown)}/3`;
      if (stage === 5 && scanStart) return `SCAN ${Math.max(0, 5 - Math.max(0, scanShown))}`;
      return LABELS[stage] ?? 'SCAN';
    },
    onEscalate: scheduleImpact,
    onEvent(e) {
      const scanning = stage === 5 && scanStart > 0;

      if (e.type === 'toggle' && e.source === 'CLOAK' && e.value) {
        // the manual's "never": cloaking drops the shields (one strike, not two)
        cloakDrop = true;
        controls.get('tog:SHIELDS')?.(false);
        cloakDrop = false;
        fallBack(0, 'CLOAK');
        return;
      }
      if (e.type === 'toggle' && e.source === 'SHIELDS') {
        if (cloakDrop) return;
        if (inputs.shields && stage === 0) { sfx.beep(); goTo(1); }
        else if (!inputs.shields && stage > 0) fallBack(0, 'SHIELDS');
        return;
      }
      if (e.type === 'lever' && e.source === 'MAIN') {
        if (stage === 1 && inputs.main <= MAIN_IDLE) { sfx.beep(); goTo(2); }
        else if (stage > 1 && inputs.main > MAIN_IDLE) {
          const now = performance.now();
          if (now - lastMainStrike < 1500) return; // one drag = one strike
          lastMainStrike = now;
          fallBack(1, 'THROTTLE');
        }
        return;
      }
      if (e.type === 'button' && e.source === 'PRIORITY') {
        if (inputs.priority && stage === 2) { sfx.beep(); goTo(3); }
        else if (inputs.priority && stage < 2) ctx.escalate('ORDER');
        else if (!inputs.priority && stage > 2) fallBack(2, 'PRIORITY');
        return;
      }
      if (e.type === 'button' && e.source === 'BOOST') {
        if (e.value && stage === 3) { boostStart = performance.now(); boostShown = -1; status(ctx.label()); }
        else if (!e.value && stage === 3 && boostStart) { boostStart = 0; status('BOOST 0/3', 900); }
        else if (e.value && stage < 3) ctx.escalate('ORDER'); // boosting into the debris unshielded
        return;
      }
      if (e.type === 'lever' && e.source === 'RCS') {
        if (stage === 4 && inputs.rcs >= RCS_MIN) { sfx.beep(); goTo(5); }
        else if (stage === 5 && inputs.rcs < RCS_MIN) { scanStart = 0; fallBack(4, 'RCS LOW'); }
        else if (scanning) { scanStart = performance.now(); ctx.escalate('MOVED'); }
        return;
      }
      if (e.type === 'button' && e.source === 'TRACK') {
        if (inputs.track && stage === 5) { scanStart = performance.now(); scanShown = -1; status(ctx.label()); }
        else if (inputs.track && stage < 5) ctx.escalate('ORDER');
        else if (!inputs.track && scanning) { scanStart = 0; ctx.escalate('SCAN OFF'); }
        return;
      }
      // Anything else touched during the hull scan spoils it.
      if (scanning && (e.type === 'lever' || e.type === 'toggle' || e.type === 'knob' || e.type === 'button' || e.type === 'radio')) {
        scanStart = performance.now();
        scanShown = -1;
        ctx.escalate('MOVED');
      }
    },
  };
})();

/* ---- II-4 growing oscillation (critical) ------------------------------- */

const oscillation: Fault = (() => {
  const ctx = ctxFor('oscillation');
  // stage = number of completed steps (0..5); step 6 (ORBIT) resolves.
  const AUX_IDLE = 5;
  const TUNE_TOLERANCE = 4;
  const DAMP_MS = 3000;
  const IDLE_MS = 15000;
  const LABELS = ['RESONANT', 'FILTER', 'TUNE', 'TUNED', 'GRAV OK'];

  let stage = 0;
  let target = 25;        // FINE TUNE value that cancels the resonance
  let ampRaw = 0.08;      // how wide the swing has grown
  let dampStart = 0;
  let dampShown = -1;
  let dampDone = false;
  let lastProgress = 0;
  let lastFeed = 0;
  let tickTimer: number | undefined;

  const tuned = () => Math.abs(inputs.fine - target) <= TUNE_TOLERANCE;
  /** 0 = far off, 1 = right on the resonance. */
  const closeness = () => Math.max(0, 1 - Math.abs(inputs.fine - target) / 45);

  const satisfied = (s: number) =>
    (s === 0 && inputs.narrow) ||
    (s === 1 && inputs.aux <= AUX_IDLE) ||
    (s === 2 && tuned()) ||
    (s === 4 && inputs.flight === 'ORBIT');

  const goTo = (next: number) => {
    const advanced = next > stage;
    stage = next;
    while (stage < 5 && satisfied(stage)) stage++;
    if (stage >= 5) { ctx.end('resolved'); return; }
    if (advanced) lastProgress = performance.now();
    if (stage !== 3) { dampStart = 0; dampDone = false; }
    status(ctx.label());
  };

  const fallBack = (to: number, reason: string) => {
    lastProgress = performance.now();
    goTo(to);
    ctx.escalate(reason);
  };

  const tick = () => {
    const now = performance.now();
    // The swing keeps growing until the frame is tuned; afterwards it decays.
    if (stage < 3) ampRaw = Math.min(0.46, ampRaw + 0.0022 * (1 + ctx.lvl() * 0.35));
    else ampRaw = Math.max(stage >= 4 ? 0.02 : 0.06, ampRaw * 0.97);
    traceFault.amp = ampRaw * (1 - 0.85 * closeness());
    traceFault.noise = inputs.narrow ? 0 : 0.22;
    traceFault.period = Math.max(8, 13 - ctx.lvl());

    if (stage === 3 && dampStart) {
      const n = Math.floor((now - dampStart) / 1000);
      if (now - dampStart >= DAMP_MS && !dampDone) {
        dampDone = true;
        sfx.beep();
        status('RESTART');
      } else if (!dampDone && n !== dampShown) {
        dampShown = n;
        sfx.tick();
        status(ctx.label());
      }
    }
    if (stage < 3 && now - lastProgress > IDLE_MS) {
      lastProgress = now;
      ctx.escalate('RESONANCE');
    }
  };

  return {
    name: 'oscillation',
    start() {
      // A fresh resonance each time, well away from the current knob setting.
      const side = inputs.fine > 0 ? -1 : inputs.fine < 0 ? 1 : (Math.random() < 0.5 ? -1 : 1);
      target = Math.round(side * (18 + Math.random() * 24));
      stage = 0;
      ampRaw = 0.08;
      dampStart = 0;
      dampDone = false;
      lastProgress = performance.now();
      traceFault.strength = 1;
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 100);
      tick();
      goTo(0);
    },
    stop() {
      window.clearInterval(tickTimer);
      traceFault.noise = 0;
    },
    label() {
      if (stage === 3 && dampStart) return dampDone ? 'RESTART' : `DAMP ${Math.max(0, 3 - Math.max(0, dampShown))}`;
      return LABELS[stage] ?? 'TUNED';
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type === 'button' && e.source === 'NARROW') {
        if (inputs.narrow && stage === 0) { sfx.beep(); goTo(1); }
        else if (!inputs.narrow && stage > 0) fallBack(0, 'FILTER');
        return;
      }
      if (e.type === 'lever' && e.source === 'AUX') {
        if (stage === 1 && inputs.aux <= AUX_IDLE) { sfx.beep(); goTo(2); }
        else if (stage > 1 && inputs.aux > AUX_IDLE) fallBack(1, 'AUX');
        return;
      }
      if (e.type === 'knob' && e.source === 'FINE TUNE') {
        if (stage === 2 && tuned()) { sfx.beep(); goTo(3); }
        else if (stage > 2 && Math.abs(inputs.fine - target) > TUNE_TOLERANCE + 2) fallBack(2, 'DETUNED');
        return;
      }
      if (e.type === 'toggle' && e.source === 'GRAV GEN') {
        if (!inputs.grav && stage === 3) { dampStart = performance.now(); dampShown = -1; dampDone = false; status(ctx.label()); }
        else if (inputs.grav && stage === 3 && dampStart && !dampDone) { dampStart = 0; ctx.escalate('EARLY'); }
        else if (inputs.grav && stage === 3 && dampDone) { sfx.beep(); goTo(4); }
        else if (!inputs.grav && stage < 3) ctx.escalate('ORDER');
        else if (!inputs.grav && stage === 4) fallBack(3, 'GRAV OFF');
        return;
      }
      if (e.type === 'radio' && e.source === 'FLIGHT MODE') {
        if (stage === 4 && inputs.flight === 'ORBIT') goTo(5);
        else if (stage < 4 && inputs.flight === 'ORBIT') ctx.escalate('ORDER');
        return;
      }
      // The manual's "never": thrust feeds the swing.
      if ((e.type === 'lever' && e.source === 'MAIN') || (e.type === 'button' && e.source === 'BOOST' && e.value)) {
        const now = performance.now();
        if (now - lastFeed < 1500) return;
        lastFeed = now;
        ampRaw = Math.min(0.46, ampRaw + 0.08);
        ctx.escalate('FEED');
      }
    },
  };
})();

/* ---- II-5 slow drift (caution) ----------------------------------------- */

const drift: Fault = (() => {
  const ctx = ctxFor('drift');
  // stage 0: IGNITION → ACC · stage 1: crank AUX IGNITION, RECAL 3…0 ·
  // stage 2: IGNITION → ON resolves.
  const RECAL_MS = 3000;
  const FLOOR = 0.08;
  const LABELS = ['DRIFT', 'STANDBY', 'RECAL OK'];

  let stage = 0;
  let recalStart = 0;
  let recalShown = -1;
  let tickTimer: number | undefined;

  const goTo = (next: number) => {
    stage = next;
    if (stage === 0 && inputs.ign === 'ACC') stage = 1;
    recalStart = 0;
    status(ctx.label());
  };

  const tick = () => {
    const now = performance.now();
    if (stage < 2 && !recalStart) {
      // the line keeps bleeding pressure until the aux bus is recalibrated
      traceFault.level -= 0.0012 * (1 + ctx.lvl() * 0.4);
      if (traceFault.level <= FLOOR) {
        traceFault.level = 0.3;
        ctx.escalate('BLEED');
      }
    } else if (stage === 2) {
      traceFault.level += (0.5 - traceFault.level) * 0.03;
    }
    if (recalStart) {
      const n = Math.floor((now - recalStart) / 1000);
      if (now - recalStart >= RECAL_MS) {
        sfx.beep();
        goTo(2);
      } else if (n !== recalShown) {
        recalShown = n;
        sfx.tick();
        status(ctx.label());
      }
    }
  };

  return {
    name: 'drift',
    start() {
      traceFault.level = 0.56;
      traceFault.strength = 1;
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 100);
      goTo(0);
    },
    stop() { window.clearInterval(tickTimer); },
    label() {
      if (recalStart) return `RECAL ${Math.max(1, 3 - Math.max(0, recalShown))}`;
      return LABELS[stage] ?? 'RECAL OK';
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type !== 'ignition') return;
      const v = String(e.value);
      if (e.source === 'IGNITION') {
        if (v === 'START') { ctx.escalate('COLD START'); if (stage === 1) goTo(0); return; }
        if (stage === 0 && v === 'ACC') { sfx.beep(); goTo(1); }
        else if (stage === 1 && v !== 'ACC') { goTo(0); ctx.escalate('MAIN KEY'); }
        else if (stage === 2 && v === 'ON') ctx.end('resolved');
        else if (stage === 2 && v === 'OFF') ctx.escalate('MAIN OFF');
        return;
      }
      if (e.source === 'AUX IGNITION') {
        if (v === 'START') {
          if (stage === 1) { recalStart = performance.now(); recalShown = -1; status(ctx.label()); }
          else if (stage === 0) ctx.escalate('ORDER');
        } else if (recalStart && v !== 'ON') {
          recalStart = 0;
          status(ctx.label());
          ctx.escalate('MOVED');
        }
      }
    },
  };
})();

/* ---- II-6 core overheat (critical emergency) ---------------------------- */

const overheat: Fault = (() => {
  const ctx = ctxFor('overheat');
  // stage = completed steps (0..5); step 6 (MIX back to 40–60) resolves.
  const MAIN_SAFE = 40;
  const MIX_LEAN = 20;
  const COOL_TO = 120;
  const MELT_AT = 190;
  const LABELS = ['OVERHEAT', 'MAIN LOW', 'MIX LEAN', 'COOLING', 'COOL OK', 'LOOP OK'];
  /** The subsystem sharing the core's coolant this shift (watch orders); switching it off diverts its coolant. */
  let loop = 'SHIELDS';
  const loopOn = () => controlValues.get(`tog:${loop}`)?.() !== false;
  /** Extra core heat per stage: the loop off (stage ≥ 3) diverts coolant. */
  const HEAT = [95, 95, 75, -45, -45, 0];

  let stage = 0;
  let meltSince = 0;
  let lastFeed = 0;
  let tickTimer: number | undefined;

  const mixOk = () => inputs.mix >= 40 && inputs.mix <= 60;
  const satisfied = (s: number) =>
    (s === 0 && inputs.main < MAIN_SAFE) ||
    (s === 1 && inputs.mix <= MIX_LEAN) ||
    (s === 2 && !loopOn()) ||
    (s === 3 && core.temp < COOL_TO) ||
    (s === 4 && loopOn()) ||
    (s === 5 && mixOk());

  const apply = () => {
    core.heat = HEAT[stage] + (stage < 3 ? ctx.lvl() * 8 : 0);
    bus.emit({ type: 'core-alert', source: 'overheat', value: stage < 4 });
  };
  const goTo = (next: number) => {
    stage = next;
    while (stage < 6 && satisfied(stage)) stage++;
    if (stage >= 6) { ctx.end('resolved'); return; }
    apply();
    status(ctx.label());
  };
  const fallBack = (to: number, reason: string) => { goTo(to); ctx.escalate(reason); };

  const tick = () => {
    const now = performance.now();
    if (stage === 3) {
      if (core.temp < COOL_TO) { sfx.beep(); goTo(4); }
      else status(ctx.label());
    }
    // Sitting in the red too long damages the core.
    if (core.temp >= MELT_AT) {
      if (!meltSince) meltSince = now;
      else if (now - meltSince > 6000) { meltSince = now; ctx.escalate('MELTDOWN'); apply(); }
    } else meltSince = 0;
  };

  return {
    name: 'overheat',
    start() {
      loop = orders.coolant();
      core.slow = true;
      meltSince = 0;
      // the alarm finds the core already hot and climbing
      if (core.temp < 150) bus.emit({ type: 'core-kick', source: 'overheat', value: 150 - core.temp });
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 250);
      goTo(0);
    },
    stop() {
      window.clearInterval(tickTimer);
      core.heat = 0;
      core.slow = false;
      bus.emit({ type: 'core-alert', source: 'overheat', value: false });
    },
    label() {
      if (stage === 3) return `COOL ${Math.round(core.temp)}`;
      return LABELS[stage] ?? 'COOL OK';
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type === 'lever' && e.source === 'MAIN') {
        if (stage === 0 && inputs.main < MAIN_SAFE) { sfx.beep(); goTo(1); }
        else if (stage > 0 && inputs.main >= MAIN_SAFE) fallBack(0, 'THROTTLE');
        return;
      }
      if (e.type === 'lever' && e.source === 'MIX') {
        if (stage === 1 && inputs.mix <= MIX_LEAN) { sfx.beep(); goTo(2); }
        else if (stage >= 2 && stage <= 4 && inputs.mix > MIX_LEAN) fallBack(1, 'MIX RICH');
        else if (stage === 5 && mixOk()) goTo(6);
        return;
      }
      if (e.type === 'toggle' && e.source === loop) {
        const on = Boolean(e.value);
        if (!on && stage === 2) { sfx.beep(); goTo(3); }
        else if (!on && stage < 2) ctx.escalate('ORDER');
        else if (on && stage === 3) fallBack(2, 'EARLY');
        else if (on && stage === 4) { sfx.beep(); goTo(5); }
        else if (!on && stage === 5) fallBack(4, 'LOOP OFF');
        return;
      }
      // The manual's "never": BOOST throws more heat at the core.
      if (e.type === 'button' && e.source === 'BOOST' && e.value) {
        const now = performance.now();
        if (now - lastFeed < 1500) return;
        lastFeed = now;
        bus.emit({ type: 'core-kick', source: 'overheat', value: 15 });
        ctx.escalate('BOOST');
        apply();
      }
    },
  };
})();

/* ---- II-7 radiation alarm (critical emergency) ------------------------- */

const radiation: Fault = (() => {
  const ctx = ctxFor('radiation');
  // stage = completed steps (0..5); step 6 (RF GAIN back up) resolves.
  const RF_SAFE = 10;
  const RF_RESTORE = 50;
  const STORM_MS = 8000;
  const DOSE_MS = 10000;
  const LABELS = ['RAD ALARM', 'LIFE OK', 'SEALED', 'SHELTER', 'CLEAR', 'UNSEALED'];

  let stage = 0;
  let stormEnd = 0;
  let stormShown = -1;
  let unsealedSince = 0;
  let tickTimer: number | undefined;

  const satisfied = (s: number) =>
    (s === 0 && inputs.lifeSupp) ||
    (s === 1 && inputs.abort) ||
    (s === 2 && inputs.rfGain <= RF_SAFE) ||
    (s === 4 && !inputs.abort) ||
    (s === 5 && inputs.rfGain >= RF_RESTORE);

  const goTo = (next: number) => {
    stage = next;
    while (stage < 6 && stage !== 3 && satisfied(stage)) stage++;
    if (stage >= 6) { ctx.end('resolved'); return; }
    if (stage === 3 && !stormEnd) { stormEnd = performance.now() + STORM_MS; stormShown = -1; }
    if (stage !== 3) stormEnd = 0;
    if (stage >= 2) unsealedSince = 0;
    else if (!unsealedSince) unsealedSince = performance.now();
    bus.emit({ type: 'rad-alert', source: 'radiation', value: stage < 4 });
    status(ctx.label());
  };
  const fallBack = (to: number, reason: string) => { goTo(to); ctx.escalate(reason); };

  const tick = () => {
    const now = performance.now();
    if (stage === 3 && stormEnd) {
      const left = Math.ceil((stormEnd - now) / 1000);
      if (left <= 0) { sfx.beep(); goTo(4); }
      else if (left !== stormShown) { stormShown = left; sfx.tick(); status(ctx.label()); }
    }
    // Every ten seconds with the bulkheads open costs a dose.
    if (stage < 2 && unsealedSince && now - unsealedSince > DOSE_MS / (1 + ctx.lvl() * 0.3)) {
      unsealedSince = now;
      ctx.escalate('DOSE');
    }
  };

  return {
    name: 'radiation',
    start() {
      stormEnd = 0;
      unsealedSince = performance.now();
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 200);
      goTo(0);
    },
    stop() {
      window.clearInterval(tickTimer);
      bus.emit({ type: 'rad-alert', source: 'radiation', value: false });
    },
    label() {
      if (stage === 3 && stormEnd) return `STORM ${Math.max(1, stormShown)}`;
      return LABELS[stage] ?? 'CLEAR';
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type === 'toggle' && e.source === 'LIFE SUPP') {
        if (inputs.lifeSupp && stage === 0) { sfx.beep(); goTo(1); }
        else if (!inputs.lifeSupp && stage > 0) fallBack(0, 'LIFE SUPP');
        return;
      }
      if (e.type === 'button' && e.source === 'ABORT') {
        if (inputs.abort && stage === 1) { sfx.beep(); goTo(2); }
        else if (inputs.abort && stage === 0) ctx.escalate('ORDER');
        else if (!inputs.abort && stage >= 2 && stage <= 3) fallBack(1, 'BREACH');
        else if (!inputs.abort && stage === 4) { sfx.beep(); goTo(5); }
        else if (inputs.abort && stage === 5) fallBack(4, 'SEALED');
        return;
      }
      if (e.type === 'knob' && e.source === 'RF GAIN') {
        if (stage === 2 && inputs.rfGain <= RF_SAFE) { sfx.beep(); goTo(3); }
        else if (stage === 3 && inputs.rfGain > RF_SAFE) fallBack(2, 'RF GAIN');
        else if (stage === 5 && inputs.rfGain >= RF_RESTORE) goTo(6);
        return;
      }
      // The manual's "never": transmitting through the storm.
      if (e.type === 'button' && e.source === 'HAIL' && e.value && stage < 4) {
        if (stormEnd) stormEnd += 3000;
        ctx.escalate('HAIL');
      }
    },
  };
})();

/* ---- II-8 collision course (critical failure) --------------------------- */

const collision: Fault = (() => {
  const ctx = ctxFor('collision');
  // stage = completed steps (0..5); step 6 (AUTOPILOT back on) resolves.
  const RCS_EVADE = 80;
  const APPROACH_MS = 28000;   // edge of the scope to the ship
  const PASS_MS = 4000;
  const LABELS = ['COLLISION', 'RADAR ON', 'LOCKED', 'MANUAL', 'RCS OK', 'CLEAR'];

  let stage = 0;
  let passStart = 0;
  let passShown = -1;
  let lastTick = 0;
  let lastFeed = 0;
  let tickTimer: number | undefined;

  /** Upper half of the scope → dive under it; lower half → climb over it. */
  const evadeMode = () => {
    const b = ((radarThreat.bearing % 360) + 360) % 360;
    return b < 90 || b > 270 ? 'REENTRY' : 'ORBIT';
  };
  const spawn = () => {
    // never close to the 3 / 9 o'clock line, so the half is always clear
    const upper = Math.random() < 0.5;
    const spread = Math.random() * 110 - 55;
    radarThreat.bearing = Math.round((upper ? 0 : 180) + spread + 360) % 360;
    radarThreat.range = 1;
  };

  const satisfied = (s: number) =>
    (s === 0 && inputs.radar) ||
    (s === 1 && inputs.scan) ||
    (s === 2 && !inputs.autopilot) ||
    (s === 3 && inputs.rcs >= RCS_EVADE);

  const goTo = (next: number) => {
    stage = next;
    while (stage < 4 && satisfied(stage)) stage++;
    if (stage >= 6) { ctx.end('resolved'); return; }
    if (stage !== 4) passStart = 0;
    radarThreat.locked = stage >= 2;
    status(ctx.label());
  };
  const fallBack = (to: number, reason: string) => { goTo(to); ctx.escalate(reason); };

  const tick = () => {
    const now = performance.now();
    const dt = now - (lastTick || now);
    lastTick = now;
    if (passStart) {
      // evading: the contact slides off the scope
      radarThreat.range = Math.min(1.15, radarThreat.range + dt / 2500);
      radarThreat.bearing += (evadeMode() === 'REENTRY' ? -1 : 1) * dt * 0.012;
      const left = Math.ceil((passStart + PASS_MS - now) / 1000);
      if (left <= 0) { passStart = 0; radarThreat.active = false; sfx.beep(); goTo(5); }
      else if (left !== passShown) { passShown = left; sfx.tick(); status(ctx.label()); }
    } else if (stage < 5) {
      radarThreat.range -= (dt / APPROACH_MS) * (1 + ctx.lvl() * 0.3);
      if (radarThreat.range <= 0.06) {
        bus.emit({ type: 'impact', source: 'collision', value: 0.9 });
        ctx.escalate('IMPACT');
        spawn(); // a new contact, from a new bearing
      }
    }
    radarThreat.label = !radarThreat.active ? '' : passStart ? 'EVADING' : radarThreat.locked ? 'LOCKED' : 'COLLISION';
  };

  return {
    name: 'collision',
    start() {
      spawn();
      radarThreat.active = true;
      passStart = 0;
      lastTick = 0;
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 50);
      goTo(0);
    },
    stop() {
      window.clearInterval(tickTimer);
      radarThreat.active = false;
      radarThreat.locked = false;
      radarThreat.label = '';
    },
    label() {
      if (passStart) return `PASS ${Math.max(1, passShown)}`;
      return LABELS[stage] ?? 'CLEAR';
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type === 'radar') {
        if (inputs.radar && stage === 0) { sfx.beep(); goTo(1); }
        else if (!inputs.radar && stage > 0 && stage < 5) fallBack(0, 'RADAR');
        return;
      }
      if (e.type === 'button' && e.source === 'SCAN') {
        if (inputs.scan && stage === 1) { sfx.beep(); goTo(2); }
        else if (inputs.scan && stage === 0) ctx.escalate('ORDER');
        else if (!inputs.scan && stage > 1 && stage < 5) fallBack(1, 'LOCK LOST');
        return;
      }
      if (e.type === 'button' && e.source === 'AUTOPILOT') {
        if (!inputs.autopilot && stage === 2) { sfx.beep(); goTo(3); }
        else if (inputs.autopilot && stage >= 3 && stage <= 4) fallBack(2, 'AUTOPILOT');
        else if (inputs.autopilot && stage === 5) goTo(6);
        return;
      }
      if (e.type === 'lever' && e.source === 'RCS') {
        if (stage === 3 && inputs.rcs >= RCS_EVADE) { sfx.beep(); goTo(4); }
        else if (stage === 4 && !passStart && inputs.rcs < RCS_EVADE) fallBack(3, 'RCS LOW');
        return;
      }
      if (e.type === 'radio' && e.source === 'FLIGHT MODE') {
        const v = String(e.value);
        if (stage === 4 && !passStart) {
          if (v === evadeMode()) { sfx.beep(); passStart = performance.now(); passShown = -1; status(ctx.label()); }
          else if (v === 'REENTRY' || v === 'ORBIT') { radarThreat.range = Math.max(0.1, radarThreat.range - 0.15); ctx.escalate('WRONG WAY'); }
        } else if (stage < 4 && (v === 'REENTRY' || v === 'ORBIT')) ctx.escalate('ORDER');
        return;
      }
      // The manual's "never": BOOST drives straight at the contact.
      if (e.type === 'button' && e.source === 'BOOST' && e.value && stage < 5) {
        const now = performance.now();
        if (now - lastFeed < 1500) return;
        lastFeed = now;
        radarThreat.range = Math.max(0.1, radarThreat.range - 0.2);
        ctx.escalate('BOOST');
      }
    },
  };
})();

/* ---- II-9 carrier slip (caution) ---------------------------------------- */

/** The ship's own carrier: what FREQUENCY reads when all is well, and how far off still counts as on it (MHz). */
export const CARRIER = { mhz: 118.5, tolerance: 0.0101, minSignal: 80 };

const carrier: Fault = (() => {
  const ctx = ctxFor('carrier');
  // Tuning and gain are read live, so they can be corrected at any time before the lock.
  const MHZ_PER_UNIT = 0.005;   // one unit of FINE TUNE
  const LOCK_MS = 3000;
  const IDLE_MS = 25000;
  const SLIP_MS = 1500;         // the slide away from the carrier, at the start

  let fineTarget = 25;          // FINE TUNE value that puts her back on the carrier
  let gainTarget = 70;          // RF GAIN value with the strongest signal
  let startedAt = 0;
  let lockStart = 0;
  let lockShown = -1;
  let lastProgress = 0;
  let best = 0;                 // furthest step reached: only a new one counts as progress
  let shown = '';
  let tickTimer: number | undefined;

  /** MHz off the carrier, rounded as the display shows it. */
  const off = () => Math.round((inputs.fine - fineTarget) * MHZ_PER_UNIT * 1000) / 1000;
  const tuned = () => Math.abs(off()) <= CARRIER.tolerance;
  const signal = () => {
    const tune = Math.max(0.15, 1 - Math.abs(inputs.fine - fineTarget) / 60);
    const gain = Math.max(0.3, 1 - Math.abs(inputs.rfGain - gainTarget) * 0.0175);
    return Math.round(94 * tune * gain);
  };
  /** 0 = off frequency, 1 = on it but weak, 2 = ready to lock. */
  const step = () => (!tuned() ? 0 : signal() < CARRIER.minSignal ? 1 : 2);

  const show = () => {
    const slide = Math.min(1, (performance.now() - startedAt) / SLIP_MS);
    bus.emit({ type: 'frequency', source: 'carrier', value: CARRIER.mhz + off() * slide });
    bus.emit({ type: 'signal', source: 'carrier', value: Math.round(82 + (signal() - 82) * slide) });
    const label = ctx.label() ?? '';
    if (label !== shown) { shown = label; status(label); }
  };
  const setLock = (on: boolean) => {
    lockStart = on ? performance.now() : 0;
    lockShown = -1;
    bus.emit({ type: 'carrier-lock', source: 'carrier', value: on ? 'locking' : 'lost' });
  };
  /** TRACK springs back out, once the press that caused it has been handled everywhere. */
  const dropTrack = () => queueMicrotask(() => controls.get('btn:TRACK')?.(false));

  const breakLock = (reason: string) => {
    setLock(false);
    lastProgress = performance.now();
    show();
    ctx.escalate(reason);
  };

  const tick = () => {
    const now = performance.now();
    if (now - startedAt < SLIP_MS + 200) show();
    if (lockStart) {
      if (now - lockStart >= LOCK_MS) { ctx.end('resolved'); return; }
      const n = Math.floor((now - lockStart) / 1000);
      if (n !== lockShown) { lockShown = n; sfx.tick(); show(); }
    } else if (now - lastProgress > IDLE_MS) {
      lastProgress = now;
      ctx.escalate('FADING');
    }
  };

  return {
    name: 'carrier',
    start() {
      // A fresh slip each time, well away from where the two knobs stand.
      const side = inputs.fine > 0 ? -1 : inputs.fine < 0 ? 1 : (Math.random() < 0.5 ? -1 : 1);
      fineTarget = Math.round(side * (16 + Math.random() * 26));
      gainTarget = Math.round(inputs.rfGain > 50 ? 25 + Math.random() * 10 : 65 + Math.random() * 20);
      startedAt = lastProgress = performance.now();
      best = 0;
      shown = '';
      setLock(false);
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 100);
      show();
    },
    stop() {
      window.clearInterval(tickTimer);
      lockStart = 0;
      for (const type of ['frequency', 'signal', 'carrier-lock']) bus.emit({ type, source: 'carrier', value: null });
    },
    label() {
      if (lockStart) return `LOCK ${3 - Math.max(0, lockShown)}`;
      return ['OFF FREQ', 'WEAK', 'CARRIER'][step()];
    },
    onEscalate: () => {},
    onEvent(e) {
      if (e.type === 'knob' && (e.source === 'FINE TUNE' || e.source === 'RF GAIN')) {
        const now = step();
        if (lockStart && now < 2) { breakLock('LOCK LOST'); dropTrack(); return; }
        if (now > best) { best = now; lastProgress = performance.now(); sfx.beep(); }
        show();
      }
      if (e.type === 'button' && e.source === 'TRACK') {
        if (e.value && !lockStart) {
          if (step() === 2) { setLock(true); show(); }
          else { ctx.escalate('NO CARRIER'); dropTrack(); }
        } else if (!e.value && lockStart) breakLock('TRACK OFF');
      }
    },
  };
})();

/* ---- II-10 gravity well (critical) -------------------------------------- */

const gravity: Fault = (() => {
  const ctx = ctxFor('gravity');
  const BURNS = 3;
  const THRUST = 50;            // MAIN needed behind every burn
  const LAP_MS = 6000;          // once round the planet
  const SINK_MS = 45000;        // from a safe orbit down to the air
  const GRACE = 5;              // degrees either side of the drawn window that still count

  let burns = 0;
  let lastTick = 0;
  let shown = '';
  let tickTimer: number | undefined;
  const well = gravityWell;

  const inView = () => inputs.globe && inputs.planet === well.planet;
  /** 0 = not found, 1 = found, 2 = in ORBIT, 3 = thrust up, 4 = burns done. The first three are read live. */
  const step = () => {
    if (burns >= BURNS) return 4;
    if (!inView()) return 0;
    if (inputs.flight !== 'ORBIT') return 1;
    return inputs.main < THRUST ? 2 : 3;
  };
  const show = () => {
    const label = ctx.label() ?? '';
    if (label !== shown) { shown = label; status(label); }
  };
  const pace = () => {
    const now = performance.now();
    well.phase = wellAngle(now);
    well.at = now;
    well.speed = (360 / LAP_MS) * (1 + ctx.lvl() * 0.12);
  };
  const slip = (reason: string, drop = 0.12) => {
    well.alt = Math.max(0.12, well.alt - drop);
    ctx.escalate(reason);
  };
  const burn = () => {
    const s = step();
    if (s === 4) return;
    if (s === 0) { slip('BLIND BURN'); return; }
    if (s < 3) { slip('ORDER', 0); return; }
    const off = Math.abs(((wellAngle(performance.now()) - well.window + 540) % 360) - 180);
    if (off > well.half + GRACE) { slip('OFF WINDOW'); return; }
    burns++;
    well.alt = Math.min(1, well.alt + 0.25);
    well.window = (well.window + 180) % 360;   // the next one is due on the far side
    well.free = burns >= BURNS;
    sfx.beep();
    show();
  };

  const tick = () => {
    const now = performance.now();
    const dt = now - (lastTick || now);
    lastTick = now;
    well.alt -= (dt / SINK_MS) * (1 + ctx.lvl() * 0.25);
    if (well.alt > 0) return;
    bus.emit({ type: 'impact', source: 'gravity', value: 0.8 });
    well.alt = 0.5;            // she skips off the top of the air
    ctx.escalate('ATMOSPHERE');
  };

  return {
    name: 'gravity',
    start() {
      // never the planet already on the screen: she has to be found
      well.planet = (inputs.planet + 1 + Math.floor(Math.random() * (GLOBE_PLANETS.length - 1))) % GLOBE_PLANETS.length;
      well.alt = 0.75;
      well.window = Math.random() < 0.5 ? 0 : 180;
      well.free = false;
      well.phase = Math.random() * 360;
      well.at = performance.now();
      well.active = true;
      burns = 0;
      lastTick = 0;
      shown = '';
      pace();
      window.clearInterval(tickTimer);
      tickTimer = window.setInterval(tick, 100);
      show();
    },
    stop() {
      window.clearInterval(tickTimer);
      well.active = false;
    },
    label: () => ['GRAVITY', 'CAUGHT', 'THRUST', `BURN ${burns + 1}/${BURNS}`, 'ESCAPE'][step()],
    onEscalate: pace,
    onEvent(e) {
      if (e.type === 'globe' || e.type === 'globe-planet') {
        if (inView() && burns < BURNS) sfx.beep();
        show();
      }
      if (e.type === 'lever' && e.source === 'MAIN') show();
      if (e.type === 'radio' && e.source === 'FLIGHT MODE') {
        if (inputs.flight === 'CRUISE' && burns >= BURNS) { ctx.end('resolved'); return; }
        show();
        if (inputs.flight === 'REENTRY') slip('REENTRY');
        else if (burns > 0 && burns < BURNS && inputs.flight !== 'ORBIT') slip('ORBIT LOST', 0);
      }
      if (e.type === 'button' && e.value && e.source === 'BOOST') burn();
      if (e.type === 'button' && e.value && e.source === 'LAND') slip('LAND');   // the manual's "never"
    },
  };
})();

const faults: Record<Pattern, Fault> = { sawtooth, flatline, spikes, oscillation, drift, overheat, radiation, collision, carrier, gravity };

/* ---- wiring ------------------------------------------------------------ */

bus.on((e) => {
  if (e.type === 'lever' && e.source === 'MIX') inputs.mix = Number(e.value);
  if (e.type === 'radio' && e.source === 'BAND') inputs.band = String(e.value);
  if (e.type === 'button' && e.source === 'DECODE') inputs.decode = Boolean(e.value);
  if (e.type === 'button' && e.source === 'RELAY') inputs.relay = Boolean(e.value);
  if (e.type === 'toggle' && e.source === 'SHIELDS') inputs.shields = Boolean(e.value);
  if (e.type === 'lever' && e.source === 'MAIN') inputs.main = Number(e.value);
  if (e.type === 'button' && e.source === 'PRIORITY') inputs.priority = Boolean(e.value);
  if (e.type === 'lever' && e.source === 'RCS') inputs.rcs = Number(e.value);
  if (e.type === 'button' && e.source === 'TRACK') inputs.track = Boolean(e.value);
  if (e.type === 'button' && e.source === 'NARROW') inputs.narrow = Boolean(e.value);
  if (e.type === 'lever' && e.source === 'AUX') inputs.aux = Number(e.value);
  if (e.type === 'knob' && e.source === 'FINE TUNE') inputs.fine = Number(e.value);
  if (e.type === 'toggle' && e.source === 'GRAV GEN') inputs.grav = Boolean(e.value);
  if (e.type === 'radio' && e.source === 'FLIGHT MODE') inputs.flight = String(e.value);
  if (e.type === 'toggle' && e.source === 'LIFE SUPP') inputs.lifeSupp = Boolean(e.value);
  if (e.type === 'radar') inputs.radar = Boolean(e.value);
  if (e.type === 'globe') inputs.globe = Boolean(e.value);
  if (e.type === 'globe-planet') inputs.planet = Number(e.value);
  if (e.type === 'button' && e.source === 'SCAN') inputs.scan = Boolean(e.value);
  if (e.type === 'button' && e.source === 'AUTOPILOT') inputs.autopilot = Boolean(e.value);
  if (e.type === 'button' && e.source === 'ABORT') inputs.abort = Boolean(e.value);
  if (e.type === 'knob' && e.source === 'RF GAIN') inputs.rfGain = Number(e.value);
  if (e.type === 'ignition' && e.source === 'IGNITION' && e.value !== 'START') inputs.ign = String(e.value);
  if (e.type === 'ignition' && e.source === 'AUX IGNITION' && e.value !== 'START') inputs.auxIgn = String(e.value);

  if (e.type === 'fault') {
    const f = faults[e.source as Pattern];
    if (!f) return;
    if (e.value) begin(f, true);
    else if (active.has(f.name)) end(f.name, 'cancelled');
    return;
  }
  for (const run of [...active.values()]) {
    if (active.get(run.fault.name) === run) run.fault.onEvent(e);
  }
});
