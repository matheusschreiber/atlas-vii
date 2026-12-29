/**
 * HORIZON: an artificial horizon in a round bezel, flown with the throttle levers:
 *   MAIN  raises the nose
 *   RCS   lowers it, by as much
 *   MIX   rolls left when rich (above 50), right when lean (below 50)
 *   AUX   rolls right
 * MAIN equal to RCS, MIX 50 and AUX 0 is level, until she
 * drifts off (drift.ts) and has to be trimmed again. A small sway rides on top.
 * Left alone she goes from off level (amber lamp) to far off (red lamp and an
 * attitude alarm) to straining: the crew shout and the hull wears (shift.ts).
 * AUTOPILOT flies her level whatever the levers say, for more fuel (campaign.ts). Out of fuel
 * she tumbles and nothing can be done about it, so nothing sounds and nothing wears.
 * Off shift she reads on, on the emergency bus: the crew keeps her level, so nothing drifts,
 * nothing sounds and nothing wears. What you left her at is waiting when your shift starts.
 * Safe mode holds the drift. Nothing drifts or sounds until the module is unbolted.
 *
 * The moving parts are nested the way the real instrument works:
 *   .hz-roll   rotate(-bank)          the whole ball turns about the centre
 *   .hz-pitch  translate(0 pitch*PX)  the ball slides behind the ship symbol
 * Unpowered (.tile.powered-off, see style.css) the lighting dies and a red OFF
 * flag drops into view.
 */
import { bus, cabinPower, el } from './utils';
import { persist } from './persist';
import { isBeingFlown, onGround } from './maneuver';
import { campaign } from './campaign';
import { sfx } from './sfx';
import { isFaultActive } from './faults';
import { isSafeMode, service } from './shift';
import { tileRank } from './ranks';
import { controls, controlValues, throttles } from './widgets';
import { LIMIT, createDrift, type Trim } from './drift';

const C = 150;          // centre of the 300 × 300 drawing
const BALL = 101;       // radius of the visible ball
const PX = 2.5;         // drawing units per degree of pitch

const line = (x1: number, y1: number, x2: number, y2: number, cls: string) =>
  `<line class="${cls}" x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"/>`;

/** A mark on the ring, `deg` clockwise from the top, between two radii. */
const radial = (deg: number, r1: number, r2: number, cls: string) => {
  const a = (deg * Math.PI) / 180;
  return line(C + Math.sin(a) * r1, C - Math.cos(a) * r1, C + Math.sin(a) * r2, C - Math.cos(a) * r2, cls);
};

/** Pitch ladder: a numbered rung every 10°, shorter ones between. */
function ladder(): string {
  let out = '';
  for (let p = -60; p <= 60; p += 2.5) {
    if (p === 0) continue;
    const y = C - p * PX;
    const ten = p % 10 === 0;
    const half = ten ? 30 : p % 5 === 0 ? 17 : 8;
    out += line(C - half, y, C + half, y, `hz-rung${ten ? ' major' : ''}`);
    if (ten) for (const side of [-1, 1]) out += `<text class="hz-num" x="${C + side * (half + 11)}" y="${y + 3.4}">${Math.abs(p)}</text>`;
  }
  return out;
}

/** Upright marks standing on the horizon line, taller every third one. */
function horizonMarks(): string {
  let out = '';
  for (let i = -15; i <= 15; i++) {
    const h = i % 3 === 0 ? 7 : 3.5;
    out += line(C + i * 9, C - h, C + i * 9, C + h, 'hz-post');
  }
  return out;
}

/** Bank scale: fine marks over the top half, long ones at the angles that matter. */
function bankScale(): string {
  let out = '';
  for (let d = -90; d <= 90; d += 5) {
    const long = [30, 60, 90].includes(Math.abs(d));
    if (d !== 0) out += radial(d, 107, long ? 120 : d % 10 === 0 ? 115 : 111, `hz-bank${long ? ' major' : ''}`);
  }
  for (let d = 100; d <= 260; d += 10) out += radial(d, 107, 110, 'hz-bank faint');
  return out;
}

const screw = (uid: string, deg: number, slot: number) => {
  const a = (deg * Math.PI) / 180;
  return `<g transform="translate(${(C + Math.sin(a) * 135).toFixed(1)} ${(C - Math.cos(a) * 135).toFixed(1)}) rotate(${slot})">
    <circle r="5.4" fill="#0a0e0f"/><circle r="4.5" fill="url(#${uid}Screw)"/><path d="M-3.4 0H3.4" stroke="#14191a" stroke-width="1.3"/></g>`;
};

const rollTo = (bank: number) => `rotate(${(-bank).toFixed(2)} ${C} ${C})`;
const pitchTo = (pitch: number) => `translate(0 ${(pitch * PX).toFixed(2)})`;

let copies = 0;
/** The instrument at a given attitude, in degrees (nose up and right bank are positive). Also drawn in the manual. */
export function horizonSvg(pitch = 0, bank = 0): string {
  const uid = `hz${++copies}`; // gradient ids of its own: the manual holds several copies
  return `
<svg viewBox="0 0 300 300" role="img" aria-label="Artificial horizon">
  <defs>
    <linearGradient id="${uid}Bezel" x1=".15" y1="0" x2=".85" y2="1">
      <stop offset="0" stop-color="#8b9794"/><stop offset=".3" stop-color="#465153"/>
      <stop offset=".65" stop-color="#1c2426"/><stop offset="1" stop-color="#3a4547"/>
    </linearGradient>
    <linearGradient id="${uid}Lip" x1=".2" y1="0" x2=".8" y2="1">
      <stop offset="0" stop-color="#0a0e0f"/><stop offset=".6" stop-color="#2c3537"/><stop offset="1" stop-color="#8d9995"/>
    </linearGradient>
    <radialGradient id="${uid}Screw" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#d3d8d0"/><stop offset=".6" stop-color="#6c7774"/><stop offset="1" stop-color="#2b3334"/>
    </radialGradient>
    <linearGradient id="${uid}Sky" gradientUnits="userSpaceOnUse" x1="0" y1="${C - 120}" x2="0" y2="${C}">
      <stop offset="0" stop-color="#143a52"/><stop offset=".6" stop-color="#2f7391"/><stop offset="1" stop-color="#8fc0c4"/>
    </linearGradient>
    <linearGradient id="${uid}Ground" gradientUnits="userSpaceOnUse" x1="0" y1="${C}" x2="0" y2="${C + 120}">
      <stop offset="0" stop-color="#9a6234"/><stop offset=".35" stop-color="#63391d"/><stop offset="1" stop-color="#2a170c"/>
    </linearGradient>
    <radialGradient id="${uid}Shade" cx=".5" cy=".46" r=".54">
      <stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset=".86" stop-color="#000" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity=".72"/>
    </radialGradient>
    <linearGradient id="${uid}Glass" x1=".25" y1="0" x2=".55" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".24"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="${uid}Ball"><circle cx="${C}" cy="${C}" r="${BALL}"/></clipPath>
    <!-- the ladder fades out before it reaches the bank pointer and the pedestal -->
    <linearGradient id="${uid}Fade" gradientUnits="userSpaceOnUse" x1="0" y1="${C - BALL}" x2="0" y2="${C + BALL}">
      <stop offset=".15" stop-color="#000"/><stop offset=".2" stop-color="#fff"/><stop offset=".8" stop-color="#fff"/><stop offset=".85" stop-color="#000"/>
    </linearGradient>
    <mask id="${uid}Window" maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><rect width="300" height="300" fill="url(#${uid}Fade)"/></mask>
  </defs>

  <circle cx="${C}" cy="${C}" r="148" fill="#050708"/>
  <circle cx="${C}" cy="${C}" r="146" fill="url(#${uid}Bezel)"/>
  <circle cx="${C}" cy="${C}" r="144.5" fill="none" stroke="#fff" stroke-opacity=".14"/>
  ${screw(uid, 45, 20)}${screw(uid, 135, -35)}${screw(uid, 225, 70)}${screw(uid, 315, 5)}
  <circle cx="${C}" cy="${C}" r="126" fill="url(#${uid}Lip)"/>
  <circle cx="${C}" cy="${C}" r="123" fill="#0b1011"/>

  <g class="hz-lit">
    ${bankScale()}
    <path class="hz-index" d="M${C} ${C - 107}l-6.5 -13h13z"/>
    <g clip-path="url(#${uid}Ball)">
      <g class="hz-roll" transform="${rollTo(bank)}">
        <g class="hz-pitch" transform="${pitchTo(pitch)}">
          <rect x="-150" y="-250" width="600" height="${C + 250}" fill="url(#${uid}Sky)"/>
          <rect x="-150" y="${C}" width="600" height="400" fill="url(#${uid}Ground)"/>
          <line class="hz-line" x1="-150" y1="${C}" x2="450" y2="${C}"/>
          ${horizonMarks()}
        </g>
        <g mask="url(#${uid}Window)"><g class="hz-pitch" transform="${pitchTo(pitch)}">${ladder()}</g></g>
        <path class="hz-pointer" d="M${C} ${C - 99}l-6.5 12h13z"/>
      </g>
      <circle cx="${C}" cy="${C}" r="${BALL}" fill="url(#${uid}Shade)"/>
      <path class="hz-pedestal" d="M${C - 30} 260Q${C - 9} 246 ${C - 6} 232H${C + 6}Q${C + 9} 246 ${C + 30} 260z"/>
    </g>
    <g class="hz-ship">
      <path class="hz-ship-edge" d="M78 ${C}H122L134 ${C + 11}M222 ${C}H178L166 ${C + 11}"/>
      <path d="M78 ${C}H122L134 ${C + 11}M222 ${C}H178L166 ${C + 11}"/>
      <circle cx="${C}" cy="${C}" r="4.6"/>
    </g>
  </g>

  <circle cx="${C}" cy="${C}" r="${BALL}" fill="none" stroke="#040606" stroke-width="3"/>
  <path d="M60 118A95 95 0 0 1 226 92Q150 92 60 118z" fill="url(#${uid}Glass)"/>
</svg>`;
}

export function horizonDisplay(): HTMLElement {
  const root = el('div', { class: 'horizon-display' });
  root.innerHTML = horizonSvg();
  fly(root);
  return root;
}

/** Attitude the levers ask for, in degrees. MAIN and RCS cancel out point for point; two points of AUX balance one point of MIX. */
const attitude = (main: number, rcs: number, mix: number, aux: number) => ({
  pitch: (main - rcs) * 0.2,            // 20° nose down … 20° nose up
  bank: aux * 0.3 - (mix - 50) * 0.6,   // 30° left … 60° right
});

/** How far off level she is, sway aside: 0 level, 1 off, 2 far off, 3 straining the hull. `was` keeps the lamp from flickering at a limit. */
function offLevel(pitch: number, bank: number, was: number): number {
  const past = (p: number, b: number, level: number) => {
    const slack = was >= level ? 1 : 0;
    return Math.abs(pitch) > p - slack || Math.abs(bank) > b - slack;
  };
  return past(15, 24, 3) ? 3 : past(10, 16, 2) ? 2 : past(5, 8, 1) ? 1 : 0;
}

/** Seconds between two attitude alarms, far off and straining. */
const ALARM_S = { far: 1.6, strain: 0.8 };

/** The module is unbolted: the operator can see the horizon, so it may ask for attention. */
export const horizonCleared = () => service.filedRank() >= tileRank('HORIZON');

/* ---- the training trigger (DEV CONTROLS drawer): throws her far off level until she is trimmed ---- */
let drilling = false;
export const isHorizonDrill = () => drilling;
/** Start the drill, or call it off. 'horizon-drill' on the bus says when it starts and ends. */
export function setHorizonDrill(on: boolean) {
  if (on === drilling || (on && (isSafeMode() || !horizonCleared() || throttles.dead))) return;
  if (on) controls.get('btn:AUTOPILOT')?.(false);   // or it would trim her for you
  drilling = on;
  bus.emit({ type: 'horizon-drill', source: 'horizon', value: on });
}

/**
 * Follow the levers with a heavy lag, plus the slow drift the operator has to
 * trim out, plus idle wander: slow swells that never
 * quite repeat with a faint tremor on top (about ±4° of bank, ±2.5° of pitch).
 */
function fly(root: HTMLElement) {
  const roll = root.querySelector<SVGGElement>('.hz-roll')!;
  const slides = root.querySelectorAll<SVGGElement>('.hz-pitch');
  const wander = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
  // the levers' remembered positions (same defaults as the THROTTLES tile)
  const levers: Record<string, number> = {
    MAIN: persist.get('lever:MAIN', 0),
    RCS: persist.get('lever:RCS', 20),
    MIX: persist.get('lever:MIX', 50),
    AUX: persist.get('lever:AUX', 0),
  };
  bus.on((e) => { if (e.type === 'lever' && e.source in levers) levers[e.source] = Number(e.value); });

  // remembered, like the levers that were set to cancel it
  let off = persist.get<Trim>('horizon:drift', { pitch: 0, bank: 0 });
  let drift = createDrift(off);
  let sinceSave = 0;
  let level = 0;  // what the HORIZON lamp in the STATUS module shows
  let alarmIn = 0;
  let strained = false;
  // a red light pulses round the module in time with the alarm (style.css); '' puts it out
  const light = el('span', { class: 'hz-alert', ariaHidden: 'true' } as any);
  let lit = '';
  const alert = (how: '' | 'far' | 'strain') => {
    if (how === lit) return;
    const tile = root.closest<HTMLElement>('.tile');
    if (!tile) return;
    lit = how;
    if (!light.isConnected) tile.append(light);
    if (how) tile.dataset.horizonAlert = how; else delete tile.dataset.horizonAlert;
    bus.emit({ type: 'horizon-alert', source: 'horizon', value: how });   // the CREW WATCH screen shows it too
  };
  const strain = (on: boolean) => {
    if (on === strained) return;
    strained = on;
    bus.emit({ type: 'horizon-strain', source: 'horizon', value: on });
  };

  // a drill shoves the drift somewhere bad; calling it off puts the old drift back
  let shove: Trim | null = null;
  let before: Trim | null = null;
  bus.on((e) => {
    if (e.type === 'horizon-drill') {
      if (e.value) {
        // the way the levers already lean, so they cannot happen to cancel it
        const now = attitude(levers.MAIN, levers.RCS, levers.MIX, levers.AUX);
        const side = (v: number) => (v ? Math.sign(v) : Math.random() < 0.5 ? -1 : 1);
        before = shove ?? off;
        shove = { pitch: side(now.pitch) * LIMIT.pitch * 0.7, bank: side(now.bank) * LIMIT.bank };
      } else if (before) { shove = before; before = null; }
    }
    // a fault, a shift or safe mode calls the drill off
    if (e.type === 'fault-started' || (e.type === 'maneuver' && e.value === 'started') || (e.type === 'shift' && e.value === 'started') || (e.type === 'safe-mode' && e.value) || (e.type === 'campaign' && e.source === 'adrift')) setHorizonDrill(false);
  });

  let { pitch, bank } = attitude(levers.MAIN, levers.RCS, levers.MIX, levers.AUX);
  let auto = false;   // the autopilot had her on the last frame
  let tumble = 0;     // 0 … 1: how far gone she is without fuel
  let still = 1;  // 0 on the ground: no sway
  let mine = cabinPower.on ? 1 : 0;   // 1: she answers to your levers and drift; 0: the crew holds her level
  let t = 0;      // seconds
  let last = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const ms = now - last;
    if (ms < 32) return; // ~30 updates a second, like the globe
    last = now;
    const dt = Math.min(ms, 100) / 1000;
    t += dt;
    const dark = !cabinPower.on;
    const cleared = horizonCleared();
    const quiet = isBeingFlown() || throttles.dead || dark;   // nose up or down is how a takeoff or landing is flown: no alarm
    // standing in port she is level, whatever the levers say (unless the drill is on)
    const adrift = throttles.dead;
    const onAuto = !adrift && Boolean(controlValues.get('btn:AUTOPILOT')?.());
    const down = !drilling && !shove && (onGround() ?? campaign.ship().at !== null);
    mine += ((dark ? 0 : 1) - mine) * (1 - Math.exp(-dt / 0.7));
    if (dark) { /* the drift waits for you */ } else if (down) { if (off.pitch || off.bank) { off = { pitch: 0, bank: 0 }; drift = createDrift(off); } } else if (shove) {
      const k = 1 - Math.exp(-dt / 0.6);
      off = { pitch: off.pitch + (shove.pitch - off.pitch) * k, bank: off.bank + (shove.bank - off.bank) * k };
      if (Math.abs(shove.pitch - off.pitch) + Math.abs(shove.bank - off.bank) < 0.1) { off = shove; shove = null; drift = createDrift(off); }
    } else if (onAuto) {
      const k = Math.exp(-dt / 0.7);
      off = { pitch: off.pitch * k, bank: off.bank * k };
    } else if (cleared && !isSafeMode() && !adrift) {
      if (auto) drift = createDrift(off);   // handed back: she starts to wander from here
      off = drift(dt);
    }
    if (!dark) auto = onAuto;
    if (!dark && (sinceSave += dt) > 5 && !drilling && !shove) { sinceSave = 0; persist.set('horizon:drift', off); }
    const want = down || onAuto ? { pitch: 0, bank: 0 } : attitude(levers.MAIN, levers.RCS, levers.MIX, levers.AUX);
    still += ((down ? 0 : 1) - still) * (1 - Math.exp(-dt / 0.7));
    const ease = 1 - Math.exp(-dt / 0.7);
    pitch += (want.pitch - pitch) * ease;
    bank += (want.bank - bank) * ease;
    tumble += ((adrift ? 1 : 0) - tumble) * (1 - Math.exp(-dt / 2.5));
    const next = adrift ? 3 : offLevel(pitch + off.pitch, bank + off.bank, level);
    if (!dark && next !== level) { level = next; bus.emit({ type: 'horizon-level', source: 'horizon', value: level }); }
    // trimmed back to level: the drill is done, and the drift she was trimmed against stays
    if (!dark && drilling && !shove && level === 0) { before = null; setHorizonDrill(false); sfx.resolved(false); }
    alert(!cleared || quiet || level < 2 ? '' : level === 3 ? 'strain' : 'far');
    // far off: the attitude alarm, twice as often once she strains
    if (level < 2 || !cleared || quiet) alarmIn = 0;
    else if ((alarmIn -= dt) <= 0) { alarmIn = level === 3 ? ALARM_S.strain : ALARM_S.far; sfx.attitude(level === 3); }
    // during a fault the procedure decides where the levers go, so she is not punished for them
    strain(level === 3 && cleared && !quiet && !isSafeMode() && !isFaultActive());
    // out of fuel: long, lurching rolls that never settle
    const calm = wander ? 1 : 0.3;
    const lurch = tumble * calm * (62 * Math.sin(t * 0.41) + 34 * Math.sin(t * 1.13 + 1) + 9 * Math.sin(t * 2.7));
    const pitching = tumble * calm * (17 * Math.sin(t * 0.57 + 2) + 11 * Math.sin(t * 1.31) + 3 * Math.sin(t * 3.3));
    const sway = lurch + still * wander * (2.4 * Math.sin(t * 0.43) + 1.3 * Math.sin(t * 0.97) + 0.3 * Math.sin(t * 2.9));
    const nod = pitching + still * wander * (1.5 * Math.sin(t * 0.31) + 0.8 * Math.sin(t * 0.79) + 0.18 * Math.sin(t * 3.7));
    roll.setAttribute('transform', rollTo((bank + off.bank) * mine + sway));
    slides.forEach((g) => g.setAttribute('transform', pitchTo((pitch + off.pitch) * mine + nod)));
  };
  requestAnimationFrame(frame);
}

