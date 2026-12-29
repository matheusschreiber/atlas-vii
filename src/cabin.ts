/**
 * Cabin power. Off watch the cabin is dark: the lights are out and every
 * console module is shut down (only START SHIFT glows, waiting). Starting a
 * shift throws the breaker: an old bulb buzzes and flickers on, then the
 * modules power up one by one. Ending the shift shuts them down again.
 *
 * Training faults (DEV CONTROLS drawer) power the console up too, and it goes
 * dark again a little after the last one is over.
 *
 * The CREW WATCH screen, the RADIO LOG, the HORIZON and the FUEL gauge are on the emergency bus and
 * keep working.
 *
 * In the dark every on/off control is off too: ignition keys at OFF,
 * latching keys released, subsystem switches down, screens unpowered. Their
 * positions are remembered and put back when the cabin powers up again.
 */
import { bus, cabinPower, el } from './utils';
import { isMuted, setMuted, sfx } from './sfx';
import { isShiftRunning } from './shift';
import { isFaultActive } from './faults';
import { isHorizonDrill } from './horizon';
import { isManeuvering } from './maneuver';
import { persist } from './persist';
import { controlPositions, controlValues, controls } from './widgets';

const BULB_MS = 1100;          // the bulb's flicker before the modules start
const STAGGER_MS = 140;        // between two modules powering up
const TRAINING_IDLE_MS = 4000; // training over: lights out after this long

type Power = 'off' | 'booting' | 'on' | 'shutting';

/* ---- on/off controls in the dark ------------------------------------------ */

const SNAPSHOT_KEY = 'cabin:controls';

/** Move controls without each one clicking and clunking (the power-down/up sounds cover it). */
function quietly(fn: () => void) {
  const was = isMuted();
  setMuted(true);
  try { fn(); } finally { setMuted(was); }
}

/** Remember every on/off control's position, then switch them all off. */
function switchOff() {
  // an earlier dark spell already holds the real positions (the page was reloaded while dark)
  if (!persist.get<Record<string, number | boolean> | null>(SNAPSHOT_KEY, null)) {
    const snap: Record<string, number | boolean> = {};
    controlValues.forEach((get, key) => { snap[key] = get(); });
    persist.set(SNAPSHOT_KEY, snap);
  }
  quietly(() => controlValues.forEach((get, key) => {
    const off = typeof get() === 'number' ? 0 : false;
    if (get() !== off) controls.get(key)?.(off);
  }));
}

/**
 * Put the on/off controls back where they were before the lights went out.
 * Called as the cabin powers up, and before a training fault sets its trap
 * (so the restore cannot undo the fault's own control changes).
 */
export function restoreControls() {
  const snap = persist.get<Record<string, number | boolean> | null>(SNAPSHOT_KEY, null);
  if (!snap) return;
  persist.set(SNAPSHOT_KEY, null);
  quietly(() => Object.entries(snap).forEach(([key, v]) => {
    if (controlValues.get(key)?.() !== v) controls.get(key)?.(v);
  }));
}

/** Every control's position by its key; on/off ones as they will be once the lights are back on. */
export type ConsoleState = Record<string, number | boolean>;
export function readConsole(): ConsoleState {
  const now: ConsoleState = {};
  controlValues.forEach((get, key) => { now[key] = get(); });
  controlPositions.forEach((get, key) => { now[key] = get(); });
  return { ...now, ...(persist.get<ConsoleState | null>(SNAPSHOT_KEY, null) ?? {}) };
}
/** Move many controls at once, with one clunk. In the dark, on/off controls take it when the power comes back. */
export function setConsole(want: ConsoleState) {
  const snap = persist.get<ConsoleState | null>(SNAPSHOT_KEY, null);
  quietly(() => Object.entries(want).forEach(([key, v]) => {
    if (snap && controlValues.has(key)) snap[key] = v;
    else if (controlValues.get(key)?.() !== v) controls.get(key)?.(v);
  }));
  if (snap) persist.set(SNAPSHOT_KEY, snap);
  else sfx.clunk();
}
/**
 * The ship shut down, as she stands in port: every lever and knob at 0, every key released, switches
 * down, ignition OFF, FLIGHT MODE on LANDING. The radar and planetary screens keep their own power.
 */
export function shutDownConsole() {
  const cold: ConsoleState = {};
  for (const key of controls.keys()) {
    if (key === 'radar:on' || key === 'globe:on') continue;
    cold[key] = key === 'radio:FLIGHT MODE' ? 4 : typeof controlValues.get(key)?.() === 'boolean' ? false : 0;
  }
  setConsole(cold);
}

export function initCabin() {
  const consoleEl = document.querySelector<HTMLElement>('.console')!;
  const shade = el('div', { class: 'cabin-shade', ariaHidden: 'true' } as any);
  consoleEl.append(shade);

  // a scrap of lined paper taped to the corner of the CREW WATCH module while the cabin is dark
  const sign = el('button', { class: 'offwatch-sign', type: 'button', title: 'Cabin power is down until a shift begins. Start one (Space)' }, [
    el('span', { class: 'cn-tape' }),
    el('span', { class: 'ow-title', textContent: 'off watch' }),
    el('span', { class: 'ow-hint' }, [
      el('kbd', { class: 'ow-key', textContent: 'SPACE' }),
      el('span', { class: 'ow-press', textContent: 'to start shift' }),
    ]),
  ]);
  sign.setAttribute('aria-keyshortcuts', 'Space');
  sign.addEventListener('click', () => document.querySelector<HTMLButtonElement>('.shift-btn:not(.running)')?.click());
  consoleEl.append(sign);
  // tiles clip what is in them, so the paper lies on the console and follows the module's corner
  const watch = document.querySelector<HTMLElement>(".dash > .tile[data-tile-id='CREW WATCH']");
  if (watch) {
    const place = () => {
      const t = watch.getBoundingClientRect(), c = consoleEl.getBoundingClientRect();
      sign.style.left = `${t.right - c.left - consoleEl.clientLeft}px`;
      sign.style.top = `${t.bottom - c.top - consoleEl.clientTop}px`;
    };
    const sizes = new ResizeObserver(place);
    for (const n of [watch, watch.parentElement!, consoleEl]) sizes.observe(n);
    new MutationObserver(place).observe(watch, { attributes: true, attributeFilter: ['style'] });   // moved in the layout editor
    place();
  }

  const tiles = () => [...document.querySelectorAll<HTMLElement>('.dash > .tile')];
  // every module gets a power cover we can fade per tile
  for (const t of tiles()) t.append(el('div', { class: 'tile-power', ariaHidden: 'true' } as any));

  let power: Power = 'off';
  let timers: number[] = [];
  let idleTimer: number | undefined;
  const later = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)); };
  const clearTimers = () => { timers.forEach((t) => window.clearTimeout(t)); timers = []; };

  /** Top-left to bottom-right, the order the modules come up in. */
  const ordered = () => tiles().sort((a, b) => {
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return (ra.top + ra.left * 0.6) - (rb.top + rb.left * 0.6);
  });

  function setDark(instant = false) {
    clearTimers();
    power = 'off';
    cabinPower.on = false;
    document.body.classList.add('cabin-dark');
    document.body.classList.remove('cabin-booting');
    for (const t of tiles()) { t.classList.add('powered-off'); t.classList.remove('powering-on'); }
    shade.classList.toggle('instant', instant);
    shade.classList.remove('bulb');
    switchOff();
  }

  function powerUp(fast = false) {
    window.clearTimeout(idleTimer);
    if (power === 'on' || power === 'booting') return;
    clearTimers();
    power = 'booting';
    restoreControls();
    cabinPower.on = true;
    document.body.classList.add('cabin-booting');
    // 1. the breaker and the bulb
    sfx.bulbOn();
    shade.classList.remove('instant');
    shade.classList.add('bulb');
    document.body.classList.remove('cabin-dark');
    // 2. modules one by one
    const list = ordered();
    const start = fast ? BULB_MS * 0.6 : BULB_MS;
    const gap = fast ? STAGGER_MS * 0.5 : STAGGER_MS;
    list.forEach((t, i) => later(start + i * gap + Math.random() * 60, () => {
      t.classList.remove('powered-off');
      t.classList.add('powering-on');
      sfx.moduleOn(i);
      later(700, () => t.classList.remove('powering-on'));
    }));
    later(start + list.length * gap + 700, () => {
      power = 'on';
      document.body.classList.remove('cabin-booting');
      shade.classList.remove('bulb');
    });
  }

  function powerDown() {
    if (power === 'off' || power === 'shutting') return;
    clearTimers();
    power = 'shutting';
    sfx.powerDown();
    // modules drop out quickly, last one first
    const list = ordered().reverse();
    list.forEach((t, i) => later(i * 45, () => t.classList.add('powered-off')));
    later(list.length * 45 + 250, () => setDark());
  }

  bus.on((e) => {
    if (e.type === 'shift' && e.value === 'started') powerUp();
    if (e.type === 'shift' && e.value === 'ended') powerDown();
    // training, or a takeoff or landing flown between shifts: something started by hand powers the console up
    const flown = e.type === 'maneuver';
    const begun = e.type === 'fault-started' || (e.type === 'horizon-drill' && e.value) || (flown && e.value === 'started');
    const over = e.type === 'fault-ended' || (e.type === 'horizon-drill' && !e.value) || (flown && ['done', 'drilled', 'aborted'].includes(String(e.value)));
    if (begun && !isShiftRunning()) powerUp(true);
    if (over && !isShiftRunning()) {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => { if (!isShiftRunning() && !isFaultActive() && !isHorizonDrill() && !isManeuvering()) powerDown(); }, TRAINING_IDLE_MS);
    }
  });

  // dark from the start (unless a remembered training fault is already back on)
  setDark(true);
  queueMicrotask(() => { if (isFaultActive()) powerUp(true); });
}
