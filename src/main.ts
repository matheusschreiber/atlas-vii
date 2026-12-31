import './saveslots';   // first: it may change which game the others read
import './style.css';
import './analytics';
import { sfx } from './sfx';
import { FLIGHT_ICONS } from './icons';
import { initLayout, isEditingLayout, setEditingLayout } from './layout';
import { createWorkspaceTab } from './workspaces';
import { el, bus, cabinPower, popLabel } from './utils';
import { persist } from './persist';
import { CARRIER, GLOBE_PLANETS, gravityWell, wellAngle, activeFaults, cancelAllFaults, core, isFaultActive, radarThreat, traceFault } from './faults';
import {
  throttles, pushButton, toggle, knob, lever, radioGroup, gauge, led, segmentDisplay, ignitionKey,
  controls, controlValues,
} from './widgets';
import { createGuidebook } from './guidebook';
import { findControl, spotlight } from './locate';
import { createSideDrawer } from './sidedrawer';
import { createStatsBoard } from './statsboard';
import { createRepairsDrawer } from './repairs';
import { createNavDrawer } from './nav';
import { createCrewBoard } from './crewboard';
import { initCrew } from './crew';
import { crewWatchScreen } from './crewscreen';
import { radioLogScreen } from './radiolog';
import { horizonCleared, horizonDisplay, isHorizonDrill, setHorizonDrill } from './horizon';
import { initFaultFx } from './faultfx';
import { initFeedback } from './feedback';
import { initCabin, restoreControls } from './cabin';
import { createSavesButton } from './saves';
import { createRankBadge, initClearance } from './clearance';
import { initPromotion } from './promotion';
import { campaign, drainFuel, fillFuel, fuel, teleport, teleportTo, teleportShip, AUTOPILOT_BURN, distressCall, testDistress, initCampaign } from './campaign';
import { planet } from './sector';
import { initEnding } from './ending';
import { initContact } from './contact';
import { endPractice, flyManeuver, initHelm } from './helm';
import { abortManeuver, currentManeuver, type Maneuver } from './maneuver';
import { emblemSvg } from './leaders';
import { dismissBoot } from './loader';
import { CATALOG, canBreakOut, createHullMeter, createShiftButton, createWalletChip, hull, isSafeMode, isShiftRunning, service, setSafeMode, type FaultInfo, formatCredits, wallet } from './shift';
import { MANEUVER_RANK, RANKS, isUnlocked, tileRank } from './ranks';
import type { Pattern } from './faults';

const app = document.querySelector<HTMLDivElement>('#app')!;

/* Simulated telemetry values — drive gauges/displays with a bit of drift so
   the panel feels alive even without user input. */
const state = {
  power: 0,          // 0-100 — main system power
  thrust: 0,         // set by throttle lever
  targetThrust: 0,
  hullPressure: 100, // kPa, the middle of the signal trace
  temp: 42,
  online: false,
};

let clockEl: HTMLElement;
let triggersDrawer: HTMLElement | null = null;   // dev server only
let statsDrawer!: HTMLElement;
let repairsDrawer!: HTMLElement;
let navDrawer!: HTMLElement;
let crewDrawer!: HTMLElement;
/** The ship's own state on the CREW WATCH screen's STATUS line (fault messages show over it). */
const shipStatus = (text: string) => bus.emit({ type: 'ship-status', source: 'ship', value: text });

function makeConsole() {
  const console_ = el('div', { class: 'console' });

  const topBar = el('div', { class: 'top-bar' }, [
    el('div', { class: 'brand' }, [
      Object.assign(el('span', { class: 'brand-flag', title: 'The Directorate · Order. Supply. Unity.' }), { innerHTML: emblemSvg('directorate') }),
      el('span', { class: 'brand-name', textContent: 'ATLAS-VII' }),
      createRankBadge(() => guidebook.open('rank-ladder', '.g-ladder')),   // straight to the chart that marks your rank
    ]),
    el('div', { class: 'clock-group' }, [
      el('div', { class: 'clock', id: 'clock' }),
      el('div', { class: 'clock fps-meter', id: 'fps', title: 'Frames per second' }),
    ]),
    el('div', { class: 'top-actions' }),
  ]);
  clockEl = topBar.querySelector('#clock') as HTMLElement;
  const actions = topBar.querySelector('.top-actions') as HTMLElement;
  actions.append(
    createSavesButton(),
    createHullMeter(),
    createWalletChip(),
    createShiftButton({
      active: () => activeFaults().length > 0 || isHorizonDrill() || Boolean(currentManeuver()?.training),
      end: () => { cancelAllFaults(); setHorizonDrill(false); endPractice(); },
    }),
  );
  // DEV CONTROLS: only on the dev server (npm run dev). The published build does not contain it.
  if (import.meta.env.DEV) {
    // Training triggers (manual chapter II, Tasks). Each one flashes the
    // screen and knocks its procedure's controls out of position, so the
    // operator has to work through the manual entry to clear it. Locked while
    // a shift is running.
    const tasks = CATALOG.map((f: FaultInfo) => faultTrigger(f.name, f.label, f.code, f.severity, f.scramble));
    triggersDrawer = createTriggersDrawer([
      { title: 'FUEL', caption: 'Manual I-5 · Not practice: these change the real tank, on shift too', items: [drainTrigger(), fillTrigger()], live: true },
      { title: 'VOYAGE', caption: 'Not practice: she really docks there, and a ship really runs dry', items: [teleportTrigger(), distressTrigger()], live: true },
      { title: 'MONEY', caption: 'Not practice: these change your real credits', items: [moneyTrigger()], live: true },
      { title: 'RANK', caption: 'Not practice: sets your real service points to the start of that rank', items: [rankTrigger()], live: true },
      { title: 'TASKS', caption: 'Manual ch. II · Faults and their procedures', items: tasks },
      { title: 'ATTITUDE', caption: 'Manual I-2 · Artificial horizon', items: [horizonTrigger()] },
      { title: 'HELM', caption: 'Manual II-5 · Practice only: nothing moves on the chart', items: [maneuverTrigger('takeoff', 'II-5'), maneuverTrigger('landing', 'II-5')] },
    ]);
  }
  statsDrawer = createStatsBoard();
  repairsDrawer = createRepairsDrawer();
  navDrawer = createNavDrawer();
  crewDrawer = createCrewBoard();

  console_.append(topBar);

  /* Dashboard: every section is a tile on one grid (see layout.ts). The panel
     builders still group each heading with its controls; the panels themselves
     are only scaffolding and are dropped. */
  const dash = el('div', { class: 'dash' });
  const sections = [leftPanel(), centerPanel(), rightPanel()].flatMap((p) => [...p.querySelectorAll<HTMLElement>(':scope > .panel-section')]);
  initLayout(dash, sections);
  console_.append(dash);

  console_.append(bottomStrip());
  console_.append(scanlines());
  console_.append(el('div', { class: 'alarm-overlay' }));
  return console_;
}

function scanlines() {
  return el('div', { class: 'scanlines', ariaHidden: 'true' } as any);
}

/* ------------------------------ LEFT PANEL ------------------------------- */
function leftPanel(): HTMLElement {
  const panel = el('section', { class: 'panel panel-left', dataset: { panelId: 'left' } });

  // Band selector: a bank of interlocking push keys (style.css), the chosen one stays in
  panel.append(divider('BAND SELECT'));
  const band = radioGroup({
    label: 'BAND',
    options: ['VHF', 'UHF', 'HF', 'SATCOM'],
    notes: ['30–300 MHz', '0.3–3 GHz', '3–30 MHz', 'RELAY'],
    initial: 1,
  });
  // one row, 2 × 2 or a stack, whichever suits the tile's shape (layout.ts)
  Object.assign(band.querySelector<HTMLElement>('.rg-list')!.dataset, { balance: '', aspect: '1' });
  panel.append(el('div', { class: 'band-keys fill-tile' }, [band]));
  // who has the watch (crew or you), on its own always-lit screen
  panel.append(divider('CREW WATCH'));
  panel.append(crewWatchScreen());
  // every call over the radio, with channel filters
  panel.append(divider('RADIO LOG'));
  panel.append(radioLogScreen());

  // Knobs
  panel.append(divider('TUNING'));
  const knobRow = el('div', { class: 'row knob-row' });
  knobRow.append(
    knob({ label: 'VOLUME', min: 0, max: 100, initial: 45 }),
    knob({ label: 'SQUELCH', min: 0, max: 10, steps: 11, initial: 3 }),
    knob({ label: 'FINE TUNE', min: -50, max: 50, initial: 0, unit: '', detent: 0 }),
    knob({ label: 'RF GAIN', min: 0, max: 100, initial: 62 }),
  );
  panel.append(knobRow);

  // Segment display for frequency + LEDs
  panel.append(divider('SIGNAL'));
  // one receiver faceplate: frequency, signal strength with its bars, and the lamps. It lays itself
  // out for the shape of its tile (style.css)
  const freq = segmentDisplay(CARRIER.mhz.toFixed(3), 'FREQUENCY MHz') as HTMLElement & { setText?: (s: string) => void };
  freq.classList.add('rx-freq');
  const signalQuality = segmentDisplay('82', 'SIGNAL %') as HTMLElement & { setText?: (s: string) => void };
  signalQuality.classList.add('rx-signal');
  const bars = Array.from({ length: 10 }, () => el('i'));
  signalQuality.querySelector('.seg-screen')!.append(el('span', { class: 'rx-bars', ariaHidden: 'true' } as any, bars));
  const showSignal = (v: number) => {
    signalQuality.setText?.(String(v).padStart(2, '0'));
    bars.forEach((bar, i) => bar.classList.toggle('on', i < Math.round(v / 10)));
  };
  showSignal(82);
  bus.on((e) => {
    if (e.type !== 'signal') return;
    showSignal(e.value == null ? 82 : Number(e.value));
    signalQuality.classList.toggle('fault-msg', e.value != null && Number(e.value) < CARRIER.minSignal);
  });
  // the carrier slips off its frequency in II-6; null puts it back
  bus.on((e) => {
    if (e.type !== 'frequency') return;
    const mhz = e.value == null ? CARRIER.mhz : Number(e.value);
    freq.setText?.(mhz.toFixed(3));
    freq.classList.toggle('fault-msg', Math.abs(mhz - CARRIER.mhz) > CARRIER.tolerance);
  });
  // LOCK: lit on the carrier, dark once it is lost, flashing while it locks on again
  const lock = led({ label: 'LOCK', color: 'amber' });
  bus.on((e) => {
    if (e.type !== 'carrier-lock') return;
    const dot = lock.querySelector('.led')!;
    dot.classList.toggle('on', e.value !== 'lost');
    dot.classList.toggle('b-fast', e.value === 'locking');
    dot.classList.toggle('b-off', e.value !== 'locking');
  });
  const lamps = el('div', { class: 'rx-lamps' }, [
    led({ label: 'TX', color: 'red', blink: 'fast', on: false }),
    led({ label: 'RX', color: 'green', blink: 'pulse' }),
    lock,
    led({ label: 'ENC', color: 'blue', blink: 'slow' }),
  ]);
  panel.append(el('div', { class: 'rx-panel fill-tile' }, [el('div', { class: 'rx-face' }, [freq, signalQuality, lamps])]));

  // Push buttons
  panel.append(divider('MODES'));
  const btnRow = el('div', { class: 'row btn-row wrap modes-row fill-tile', dataset: { balance: '', aspect: '1.45' } });
  btnRow.append(
    pushButton({ label: 'SCAN', color: 'white', size: 'md', latching: true }),
    pushButton({ label: 'HAIL', color: 'green', size: 'md' }),
    pushButton({ label: 'JAM', color: 'red', size: 'md', danger: true }),
    pushButton({ label: 'RELAY', color: 'blue', size: 'md', latching: true }),
    pushButton({ label: 'TRACK', color: 'amber', size: 'md', latching: true }),
    pushButton({ label: 'DECODE', color: 'green', size: 'md', latching: true }),
    pushButton({ label: 'PRIORITY', color: 'red', size: 'md', latching: true }),
    pushButton({ label: 'NARROW', color: 'white', size: 'md', latching: true }),
  );
  // long legends (PRIORITY) are engraved condensed so every key can carry the same big type
  btnRow.querySelectorAll<HTMLElement>('.legend').forEach((l) => l.classList.toggle('long', (l.textContent ?? '').length > 6));
  panel.append(btnRow);

  return spreadSections(panel);
}

/* ------------------------------ CENTER PANEL ----------------------------- */
function centerPanel(): HTMLElement {
  const panel = el('section', { class: 'panel panel-center', dataset: { panelId: 'center' } });

  // Gauges
  panel.append(divider('GAUGES'));
  const gaugeRow = el('div', { class: 'row gauge-row' });
  gaugeRow.append(
    gauge({ label: 'THRUST', min: 0, max: 100, redline: 85, unit: '%', driver: () => state.thrust }),
    gauge({ label: 'CORE TEMP', min: 0, max: 200, redline: 160, unit: '°', driver: () => state.temp }),
    // collision warning beacon, centred in the row: dark until a collision course; faultfx.ts spins its light around it
    // framed like the gauges, so it reads as a fifth (narrow) instrument
    el('div', { class: 'beacon-panel', title: 'Collision warning beacon' }, [
      el('div', { class: 'gauge-label', textContent: 'PROX' }),
      el('div', { class: 'beacon-bulb' }, [
        el('span', { class: 'beacon-dome' }, [el('span', { class: 'beacon-sweep' }), el('span', { class: 'beacon-lamp' })]),
        el('span', { class: 'beacon-cage' }),
      ]),
      el('div', { class: 'gauge-readout beacon-state' }, [el('span', { class: 'ok', textContent: 'CLEAR' }), el('span', { class: 'alert', textContent: 'ALERT' })]),
    ]),
    gauge({ label: 'POWER', min: 0, max: 100, redline: 92, unit: '%', driver: () => state.power }),
    fuelGauge(),
  );
  panel.append(gaugeRow);

  // Throttles and master controls: separate sections that sit side by side
  // when they share a row (see .panel.spread in style.css).
  const throttleBay = el('div', { class: 'control-bay throttle-bay fill-tile', dataset: { section: 'THROTTLES' } });
  throttleBay.append(divider('THROTTLES'));
  const leverRow = el('div', { class: 'row lever-row' });
  leverRow.append(
    lever({
      label: 'MAIN',
      color: 'amber',
      initial: 0,
      onChange: (v) => { state.targetThrust = v; },
    }),
    lever({ label: 'AUX', color: 'blue', initial: 0 }),
    lever({ label: 'RCS', color: 'green', initial: 20 }),
    lever({ label: 'MIX', color: 'red', initial: 50 }),
  );
  throttleBay.append(leverRow);
  panel.append(throttleBay);

  // Big action row: ignition + master buttons
  const masterBay = el('div', { class: 'control-bay master-bay fill-tile', dataset: { section: 'MASTER' } });
  masterBay.append(divider('MASTER'));
  const masterRow = el('div', { class: 'row master-row' });
  masterRow.append(
    ignitionKey(() => {
      state.online = true;
      state.power = 100;
      persist.set('ship:online', true);
      shipStatus('ONLINE');
      sfx.beep();
    }),
    ignitionKey(() => {
      state.power = Math.max(state.power, 75);
      sfx.beep();
    }, 'AUX IGNITION'),
    masterDome(pushButton({
      label: 'BOOST',
      sub: 'HOLD',
      color: 'red',
      size: 'xl',
      shape: 'round',
      danger: true,
    })),
    masterKorry(pushButton({
      label: 'ABORT',
      sub: 'EMERGENCY',
      color: 'red',
      size: 'lg',
      shape: 'square',
      danger: true,
      latching: true,
    }), 'ACTIVE'),
    masterKorry(pushButton({
      label: 'AUTOPILOT',
      color: 'green',
      size: 'lg',
      shape: 'square',
      latching: true,
    }), 'ENGAGED'),
  );
  masterBay.append(masterRow);
  panel.append(masterBay);

  // Navigation: three modules (planetary view, flight mode selector, radar)
  panel.append(divider('PLANETARY VIEW'));
  panel.append(el('div', { class: 'flight-mode-row nav-single' }, [globeDisplay()]));
  panel.append(divider('FLIGHT MODE'));
  // round halo buttons strung along the flight path (style.css): a column, or a row in a wide tile
  const phases = ['LAUNCH', 'ORBIT', 'CRUISE', 'REENTRY', 'LANDING'];
  const flight = radioGroup({ label: 'FLIGHT MODE', options: phases, icons: phases.map((p) => FLIGHT_ICONS[p]), initial: 2 });
  Object.assign(flight.querySelector<HTMLElement>('.rg-list')!.dataset, { balance: '', aspect: '1.8' });
  panel.append(el('div', { class: 'flight-keys fill-tile' }, [flight]));
  panel.append(divider('RADAR'));
  panel.append(el('div', { class: 'flight-mode-row nav-single' }, [radarDisplay()]));
  // artificial horizon: flown with the throttle levers
  panel.append(divider('HORIZON'));
  panel.append(horizonDisplay());

  return spreadSections(panel);
}

/* ------------------------------ RIGHT PANEL ------------------------------ */
function rightPanel(): HTMLElement {
  const panel = el('section', { class: 'panel panel-right', dataset: { panelId: 'right' } });

  // Toggles grid
  panel.append(divider('SUBSYSTEMS'));
  const togRow = el('div', { class: 'row toggle-row subsystem-row' });
  togRow.append(
    toggle({ label: 'LIFE SUPP', initial: true }),
    toggle({ label: 'SHIELDS', initial: true }),
    toggle({ label: 'CLOAK' }),
    toggle({ label: 'GRAV GEN', initial: true }),
    toggle({ label: 'BEACON' }),
    toggle({ label: 'NAV LIGHT', initial: true }),
  );
  panel.append(togRow);

  // Small buttons matrix
  panel.append(divider('KEYPAD'));
  // A shaped plate (style.css): the visor sits in a notch at the top right and the keys fan out
  // like a barrel, four rows of three, filling the whole tile. ERASE and SEND flank the 0.
  const keypadBay = el('div', { class: 'keypad-bay fill-tile' });
  const keypadDisplay = segmentDisplay('------', 'ENTER CODE') as HTMLElement & { setText?: (s: string) => void };
  keypadDisplay.classList.add('keypad-display');
  const grid = el('div', { class: 'keypad' });
  const KEYPAD_MAX = 6;   // digits the visor holds
  let keypadValue = '';
  const showKeypad = () => keypadDisplay.setText?.(keypadValue || '------');
  const keypadKey = (label: string, color: 'white' | 'red' | 'green', onPress: (pressed: boolean) => void) => {
    const key = pushButton({ label, color, silent: true, size: 'sm', shape: 'square', onPress });
    grid.append(key);
    return key;
  };
  const digitKey = (k: string) => keypadKey(k, 'white', (pressed) => {
    if (!pressed) return;
    sfx.dtmf(k);
    if (keypadValue.length < KEYPAD_MAX) keypadValue += k;
    showKeypad();
  });
  ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(digitKey);
  // ERASE: a tap takes back the last digit, holding it clears the visor
  let eraseHold: number | undefined;
  const eraseButton = keypadKey('ERASE', 'red', (pressed) => {
    window.clearTimeout(eraseHold);
    if (!pressed) return;
    sfx.keyErase();
    keypadValue = keypadValue.slice(0, -1);
    showKeypad();
    if (keypadValue) eraseHold = window.setTimeout(() => { sfx.keyErase(); keypadValue = ''; showKeypad(); }, 450);
  });
  eraseButton.classList.add('kp-erase');
  eraseButton.title = 'Tap: last digit · Hold: clear all';
  digitKey('0');
  const sendButton = keypadKey('SEND', 'green', (pressed) => {
    if (!pressed) return;
    sfx.keySend();
    const sentValue = keypadValue || '------';
    bus.emit({ type: 'keypad-send', source: 'keypad', value: keypadValue });
    keypadDisplay.setText?.('SENT');
    setTimeout(() => {
      if (keypadDisplay.textContent?.includes('SENT')) keypadDisplay.setText?.(sentValue);
    }, 900);
  });
  sendButton.classList.add('kp-send');
  keypadBay.append(keypadDisplay, grid, el('span', { class: 'kp-stripes' }));
  panel.append(keypadBay);

  // Status LEDs
  panel.append(divider('STATUS'));
  const ledStrip = el('div', { class: 'status-lamps', dataset: { balance: '', aspect: '2.4' } });
  ledStrip.append(
    hullLed(),
    alertLed('TEMP', 'green', 'core-alert'),
    alertLed('RAD', 'green', 'rad-alert'),
    horizonLed(),
    fuelLed(),
  );
  panel.append(ledStrip);

  panel.append(divider('SIGNAL TRACE'));
  panel.append(timeSeriesChart());

  return spreadSections(panel);
}

function radarDisplay(): HTMLElement {
  const root = el('div', { class: 'radar-display' });
  const power = el('button', { class: 'radar-power', type: 'button', ariaLabel: 'Radar power' } as any);
  power.append(el('span', { class: 'radar-power-led' }), el('span', { class: 'radar-power-txt' }));
  const header = el('div', { class: 'radar-header' }, [
    power,
    el('span', { class: 'radar-title', textContent: 'ACTIVE RADAR' }),
    el('span', { class: 'radar-status', textContent: 'SCANNING' }),
  ]);
  const screen = el('div', { class: 'radar-screen' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 200 150');
  svg.setAttribute('aria-label', 'Animated radar display');
  svg.innerHTML = `
    <defs>
      <radialGradient id="radarGlow" cx="50%" cy="50%" r="62%">
        <stop offset="0%" stop-color="#173d2b" />
        <stop offset="100%" stop-color="#06100c" />
      </radialGradient>
    </defs>
    <rect width="200" height="150" fill="url(#radarGlow)" />
    <g class="radar-grid">
      <circle cx="100" cy="75" r="22" />
      <circle cx="100" cy="75" r="44" />
      <circle cx="100" cy="75" r="66" />
      <path d="M34 75H166 M100 9V141" />
    </g>
    <g class="radar-threat" style="display:none">
      <line class="threat-vector" x1="0" y1="0" x2="0" y2="0" />
      <circle class="threat-ring" r="6" />
      <circle class="threat-blip" r="3" />
      <path class="threat-lock" d="M-9 -5V-9H-5 M5 -9H9V-5 M9 5V9H5 M-5 9H-9V5" />
    </g>
    <circle class="radar-center" cx="100" cy="75" r="2.5" />
  `;
  // The sweep arm is an overlay turned by a CSS animation (one turn per ~15 s):
  // composited, so the radar screen is not repainted every frame.
  const sweepLayer = el('div', { class: 'radar-sweep-layer', ariaHidden: 'true' } as any);
  sweepLayer.innerHTML = '<svg viewBox="0 0 200 150"><g class="radar-sweep"><path d="M100 75L100 10" /></g></svg>';
  screen.append(svg, sweepLayer);
  root.append(header, screen);

  const status = header.querySelector('.radar-status') as HTMLElement;
  const threat = svg.querySelector('.radar-threat') as SVGGElement;
  const threatVector = svg.querySelector('.threat-vector') as SVGLineElement;
  let threatShown = false;
  let threatLabel = '';
  /** Collision contact (II-10): drawn every frame from the fault controller. */
  const drawThreat = () => {
    const show = radarOn && radarThreat.active;
    if (show !== threatShown) {
      threatShown = show;
      threat.style.display = show ? '' : 'none';
      root.classList.toggle('threat', show);
      if (!show) status.textContent = radarOn ? 'SCANNING' : 'OFFLINE';
    }
    if (!show) return;
    const a = (radarThreat.bearing * Math.PI) / 180;
    const r = 66 * Math.max(0, radarThreat.range);
    const x = 100 + Math.sin(a) * r;
    const y = 75 - Math.cos(a) * r;
    threat.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    // heading line: points at the ship while closing in
    threatVector.setAttribute('x2', ((100 - x) * 0.35).toFixed(1));
    threatVector.setAttribute('y2', ((75 - y) * 0.35).toFixed(1));
    threat.classList.toggle('locked', radarThreat.locked);
    threat.classList.toggle('evading', radarThreat.label === 'EVADING');
    if (radarThreat.label !== threatLabel) {
      threatLabel = radarThreat.label;
      status.textContent = threatLabel || 'SCANNING';
    }
  };
  let radarOn = persist.get('radar:on', true);
  const applyPower = () => {
    root.classList.toggle('off', !radarOn);
    power.classList.toggle('on', radarOn);
    (power.querySelector('.radar-power-txt') as HTMLElement).textContent = radarOn ? 'ON' : 'OFF';
    status.textContent = radarOn ? 'SCANNING' : 'OFFLINE';
  };
  controls.set('radar:on', (v) => { if (Boolean(v) !== radarOn) power.click(); });
  controlValues.set('radar:on', () => radarOn);
  power.addEventListener('click', () => {
    radarOn = !radarOn;
    persist.set('radar:on', radarOn);
    if (radarOn) sfx.toggleOn(); else sfx.toggleOff();
    applyPower();
    bus.emit({ type: 'radar', source: 'radar', value: radarOn });
  });
  applyPower();
  // Only the collision contact (II-10) needs drawing per frame; it returns
  // straight away while there is none.
  const scan = () => {
    drawThreat();
    requestAnimationFrame(scan);
  };
  requestAnimationFrame(scan);
  return root;
}

function globeDisplay(): HTMLElement {
  const root = el('div', { class: 'globe-display' });
  const previous = el('button', { class: 'globe-nav', type: 'button', textContent: '‹', ariaLabel: 'Previous planet' } as any);
  const title = el('span', { class: 'globe-title', textContent: 'PLANETARY VIEW' });
  const planetName = el('span', { class: 'planet-name', textContent: 'EARTH' });
  const next = el('button', { class: 'globe-nav', type: 'button', textContent: '›', ariaLabel: 'Next planet' } as any);
  const power = el('button', { class: 'globe-power', type: 'button', ariaLabel: 'Globe power' } as any);
  power.append(el('span', { class: 'radar-power-led' }), el('span', { class: 'radar-power-txt' }));
  const selector = el('div', { class: 'globe-selector' }, [previous, planetName, next]);
  const header = el('div', { class: 'globe-header' }, [power, title, selector]);
  const screen = el('div', { class: 'globe-screen' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 200 150');
  svg.setAttribute('aria-label', 'Spinning wireframe globe');
  svg.innerHTML = `
    <defs>
      <radialGradient id="globeSurface" cx="38%" cy="32%" r="70%">
        <stop offset="0%" stop-color="#285c58" />
        <stop offset="62%" stop-color="#123638" />
        <stop offset="100%" stop-color="#061313" />
      </radialGradient>
    </defs>
    <ellipse class="globe-orbit" cx="100" cy="75" rx="76" ry="22" />
    <circle class="globe-sphere" cx="100" cy="75" r="58" />
    <g class="globe-latitudes">
      <ellipse cx="100" cy="75" rx="58" ry="17" />
      <ellipse cx="100" cy="75" rx="58" ry="35" />
      <ellipse cx="100" cy="75" rx="58" ry="50" />
      <path d="M42 75H158" />
    </g>
    <g class="globe-frame">
      <path d="M35 20H50 M35 20V35 M165 20H150 M165 20V35 M35 130H50 M35 130V115 M165 130H150 M165 130V115" />
    </g>
    <circle class="globe-pole" cx="100" cy="17" r="2" />
    <circle class="globe-pole" cx="100" cy="133" r="2" />
  `;
  // Meridians change every frame: they get their own overlay SVG (own layer), so
  // the glowing sphere underneath is painted once, not 60 times a second.
  const meridianSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  meridianSvg.setAttribute('viewBox', '0 0 200 150');
  meridianSvg.setAttribute('class', 'globe-meridian-layer');
  meridianSvg.setAttribute('aria-hidden', 'true');
  const meridians = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  meridians.setAttribute('class', 'globe-meridians');
  [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4].forEach((phase) => {
    const ellipse = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    ellipse.setAttribute('cx', '100');
    ellipse.setAttribute('cy', '75');
    ellipse.setAttribute('ry', '58');
    ellipse.dataset.phase = String(phase);
    meridians.append(ellipse);
  });
  meridianSvg.append(meridians);
  // II-11: the ship caught in a planet's gravity. The view zooms out (.well) and her orbit is drawn
  // around the planet that holds her; the far side of it passes behind the globe.
  const R = 40.6;   // the globe's radius while zoomed out (58 × 0.7, see .well in style.css)
  const wellSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wellSvg.setAttribute('viewBox', '0 0 200 150');
  wellSvg.setAttribute('class', 'globe-well');
  wellSvg.setAttribute('aria-hidden', 'true');
  wellSvg.innerHTML = `
    <defs><clipPath id="globeBehind"><path clip-rule="evenodd" d="M-100 -100H300V250H-100Z M${100 - R} 75a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0Z"/></clipPath></defs>
    <g class="gw-orbit" transform="rotate(-18 100 75)">
      <path class="gw-path" data-back clip-path="url(#globeBehind)"/><path class="gw-path" data-front/>
      <path class="gw-window"/>
      <circle class="gw-ship" r="3.4"/>
    </g>
    <text class="gw-alt" x="100" y="15"></text>`;
  const wq = (s: string) => wellSvg.querySelector<SVGElement>(s)!;
  const [back, front, burnArc, shipDot, altText] = ['[data-back]', '[data-front]', '.gw-window', '.gw-ship', '.gw-alt'].map(wq);
  let wellShape = '';
  const drawWell = (now: number) => {
    root.classList.toggle('well', gravityWell.active);
    if (!gravityWell.active) { root.classList.remove('held', 'free', 'burn-now'); return; }
    const held = planetIndex === gravityWell.planet;
    root.classList.toggle('held', held);
    root.classList.toggle('free', gravityWell.free);
    const text = held ? `ALT ${Math.max(0, Math.round(gravityWell.alt * 100))} %` : 'NO TRAJECTORY';
    if (altText.textContent !== text) altText.textContent = text;
    if (!held) { root.classList.remove('burn-now'); return; }
    const rx = Math.round((R + 3 + gravityWell.alt * 41) * 5) / 5, ry = rx * 0.32;
    const at = (deg: number) => [100 + rx * Math.cos((deg * Math.PI) / 180), 75 + ry * Math.sin((deg * Math.PI) / 180)];
    const shape = `${rx}|${gravityWell.window}`;
    if (shape !== wellShape) {
      wellShape = shape;
      back.setAttribute('d', `M${100 - rx} 75A${rx} ${ry} 0 0 1 ${100 + rx} 75`);
      front.setAttribute('d', `M${100 + rx} 75A${rx} ${ry} 0 0 1 ${100 - rx} 75`);
      const [x1, y1] = at(gravityWell.window - gravityWell.half), [x2, y2] = at(gravityWell.window + gravityWell.half);
      burnArc.setAttribute('d', `M${x1.toFixed(1)} ${y1.toFixed(1)}A${rx} ${ry} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    }
    const a = wellAngle(now), [x, y] = at(a);
    shipDot.setAttribute('cx', x.toFixed(1));
    shipDot.setAttribute('cy', y.toFixed(1));
    // behind the globe she is only a ghost
    shipDot.setAttribute('opacity', a > 180 && Math.hypot(x - 100, y - 75) < R ? '0.2' : '1');
    const off = Math.abs(((a - gravityWell.window + 540) % 360) - 180);
    root.classList.toggle('burn-now', !gravityWell.free && off <= gravityWell.half);
  };
  screen.append(svg, meridianSvg, wellSvg);
  root.append(header, screen);

  const planets = [
    { name: GLOBE_PLANETS[0], colors: ['#285c58', '#123638', '#061313'] },
    { name: GLOBE_PLANETS[1], colors: ['#8b4936', '#4f211d', '#170d0d'] },
    { name: GLOBE_PLANETS[2], colors: ['#777c78', '#3c4442', '#101515'] },
    { name: GLOBE_PLANETS[3], colors: ['#9b7652', '#5d4432', '#1b1512'] },
  ];
  const gradientStops = [...svg.querySelectorAll<SVGStopElement>('#globeSurface stop')];
  let planetIndex = 0;
  const setPlanet = (index: number) => {
    planetIndex = (index + planets.length) % planets.length;
    const planet = planets[planetIndex];
    planetName.textContent = planet.name;
    gradientStops.forEach((stop, stopIndex) => stop.setAttribute('stop-color', planet.colors[stopIndex]));
  };
  const page = (step: number) => {
    setPlanet(planetIndex + step);
    persist.set('globe:planet', planetIndex);
    sfx.tick();
    bus.emit({ type: 'globe-planet', source: 'globe', value: planetIndex });
  };
  previous.addEventListener('click', () => page(-1));
  next.addEventListener('click', () => page(1));
  setPlanet(persist.get('globe:planet', 0));

  // Power switch, like the radar's (state is remembered).
  let globeOn = persist.get('globe:on', true);
  const applyPower = () => {
    root.classList.toggle('off', !globeOn);
    power.classList.toggle('on', globeOn);
    (power.querySelector('.radar-power-txt') as HTMLElement).textContent = globeOn ? 'ON' : 'OFF';
  };
  controls.set('globe:on', (v) => { if (Boolean(v) !== globeOn) power.click(); });
  controlValues.set('globe:on', () => globeOn);
  power.addEventListener('click', () => {
    globeOn = !globeOn;
    persist.set('globe:on', globeOn);
    if (globeOn) sfx.toggleOn(); else sfx.toggleOff();
    applyPower();
    bus.emit({ type: 'globe', source: 'globe', value: globeOn });
  });
  applyPower();

  let rotation = 0;
  const ellipses = [...meridians.querySelectorAll<SVGEllipseElement>('ellipse')].map((e) => ({ e, phase: Number(e.dataset.phase) }));
  // Time-based, ~30 updates a second: the slow spin looks the same and costs half.
  let lastSpin = 0;
  const spin = (now: number) => {
    requestAnimationFrame(spin);
    // switched off: the globe stops turning (drawn once, so it isn't blank)
    if (((!globeOn || !cabinPower.on) && lastSpin) || now - lastSpin < 32) return;
    lastSpin = now;
    rotation = now * 0.00072;
    drawWell(performance.now());
    ellipses.forEach(({ e: ellipse, phase }) => {
      const c = Math.abs(Math.cos(rotation + phase));
      ellipse.setAttribute('rx', Math.max(1.5, 58 * c).toFixed(1));
      // presentation attribute, not inline style: avoids a style recalc per frame
      ellipse.setAttribute('opacity', (0.35 + 0.55 * c).toFixed(2));
    });
  };
  requestAnimationFrame(spin);
  return root;
}

function timeSeriesChart(): HTMLElement {
  const root = el('div', { class: 'time-series' });
  const header = el('div', { class: 'time-series-header' }, [
    el('span', { textContent: 'HULL PRESSURE' }),
  ]);
  const readout = el('span', { class: 'time-series-readout', textContent: '100.0 kPa' });
  const controls = el('div', { class: 'time-series-controls' });
  // One fixed sweep speed: the fault patterns in the manual are drawn at it.
  const speed = 1;
  controls.append(readout);
  header.append(controls);
  const screen = el('div', { class: 'time-series-screen' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 360 112');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', 'Live control response time series');
  const grid = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  grid.setAttribute('class', 'time-series-grid');
  grid.setAttribute('d', [
    'M0 18H360 M0 38H360 M0 58H360 M0 78H360 M0 98H360',
    'M30 0V112 M90 0V112 M150 0V112 M210 0V112 M270 0V112 M330 0V112',
  ].join(' '));
  const trace = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  trace.setAttribute('class', 'time-series-trace');
  const glow = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  glow.setAttribute('class', 'time-series-glow');
  svg.append(grid, glow, trace);
  screen.append(svg);
  root.append(header, screen);

  const pressureSignal = () => Math.max(0.08, Math.min(0.92, (state.hullPressure - 75) / 50));
  const values = Array.from({ length: 60 }, () => pressureSignal());
  let signal = pressureSignal();
  let target = signal;
  let sampleAccumulator = 0;

  /* Fault patterns (see guidebook chapter II), driven by src/faults.ts.
     `faultMix` eases toward traceFault.strength so patterns grow out of the
     normal trace and melt back into it when the fault is solved. */
  let faultMix = 0;
  let sawPhase = 0;
  let sampleIndex = 0;
  let oscPhase = 0;
  const spikeQueue: number[] = [];
  bus.on((e) => {
    if (e.type !== 'impact' || e.source === 'collision') return;
    const h = Number(e.value) || 0.9;
    // one burst: narrow spikes with short dips between them
    if (spikeQueue.length < 40) spikeQueue.push(h, 0.33, 0.36, h * 0.9, 0.32, h * 0.97, 0.36, 0.38, h * 0.8);
  });
  const faultSample = (normal: number) => {
    // failures are read on gauges and lamps, not the trace
    if (traceFault.pattern === 'overheat' || traceFault.pattern === 'radiation' || traceFault.pattern === 'collision' || traceFault.pattern === 'carrier' || traceFault.pattern === 'gravity') return normal;
    faultMix += (traceFault.strength - faultMix) * (traceFault.strength > faultMix ? 0.04 : 0.025);
    if (faultMix < 0.002) return normal;
    let patterned: number;
    if (traceFault.pattern === 'flatline') {
      // dead line: no wander, no grain
      patterned = traceFault.level;
    } else if (traceFault.pattern === 'oscillation') {
      // resonance: a sine whose width is driven by the fault (grows until tuned),
      // buried in static until the NARROW filter is engaged
      oscPhase += (Math.PI * 2) / traceFault.period;
      patterned = 0.5 + traceFault.amp * Math.sin(oscPhase) + (Math.random() - 0.5) * traceFault.noise;
    } else if (traceFault.pattern === 'drift') {
      // pressure bleed: the line keeps its texture but sinks steadily
      patterned = traceFault.level + 0.025 * Math.sin(sampleIndex * 0.06) + (Math.random() - 0.5) * 0.025;
    } else if (traceFault.pattern === 'spikes') {
      // calm, low line with tall narrow bursts on each impact
      const spike = spikeQueue.shift();
      patterned = spike ?? 0.36 + (Math.random() - 0.5) * 0.02;
    } else {
      // sawtooth: slow linear climb, then a sharp drop back to the base
      sawPhase = (sawPhase + 1 / traceFault.period) % 1;
      patterned = 0.5 - traceFault.amp / 2 + sawPhase * traceFault.amp;
    }
    return normal + (patterned - normal) * faultMix;
  };

  // Time-based: 60 samples a second whatever the monitor's refresh rate, so a
  // 144 Hz screen neither scrolls the trace faster (fault periods are counted in
  // samples) nor rebuilds the polylines 144 times a second.
  const SAMPLES_PER_MS = 60 / 1000;
  let lastFrame = 0;
  let readAt = 0;
  let shownLevel = signal;   // the line's newest height, less its grain
  const render = (now: number) => {
    requestAnimationFrame(render);
    const dt = lastFrame ? Math.min(100, now - lastFrame) : 1000 / 60;
    lastFrame = now;
    // unpowered: the trace freezes (and is hidden behind NO SIGNAL)
    if (!cabinPower.on) return;
    sampleAccumulator += dt * SAMPLES_PER_MS * speed;
    if (sampleAccumulator < 1) return;
    while (sampleAccumulator >= 1) {
      signal += (target - signal) * 0.12;
      target += (pressureSignal() - target) * 0.018;
      // Nominal trace: slow drift + medium wobble + fine grain, so a dead
      // flatline (II-2) is unmistakable next to it.
      sampleIndex++;
      const wander =
        0.07 * Math.sin(sampleIndex * 0.021) +
        0.04 * Math.sin(sampleIndex * 0.067 + 1.3) +
        0.022 * Math.sin(sampleIndex * 0.19 + 0.4) +
        (Math.random() - 0.5) * 0.04;
      const sample = Math.max(0.04, Math.min(0.96, faultSample(signal + wander)));
      values.push(sample);
      values.shift();
      shownLevel += (sample - shownLevel) * 0.35;
      sampleAccumulator -= 1;
    }
    const points = values.map((value, index) => `${((index / (values.length - 1)) * 360).toFixed(1)},${(102 - Math.max(0.04, Math.min(0.96, value)) * 92).toFixed(1)}`).join(' ');
    trace.setAttribute('points', points);
    glow.setAttribute('points', points);
    // the number follows the line, faults included; a few updates a second keep it readable
    if (now - readAt > 200) { readAt = now; readout.textContent = `${(75 + shownLevel * 50).toFixed(1)} kPa`; }
  };
  bus.on((event) => {
    if (event.type === 'button') target += event.value ? 0.16 : -0.06;
    if (event.type === 'toggle') target += event.value ? 0.12 : -0.1;
    if (event.type === 'knob' || event.type === 'lever') {
      const value = Number(event.value);
      if (Number.isFinite(value)) target += (value > 50 ? 0.1 : -0.05);
    }
    target = Math.max(0.08, Math.min(0.92, target));
  });
  requestAnimationFrame(render);
  return root;
}

/* ------------------------------ BOTTOM STRIP ----------------------------- */
function bottomStrip(): HTMLElement {
  const strip = el('div', { class: 'bottom-strip' });
  const ticker = el('div', { class: 'ticker' });
  const tickerInner = el('div', { class: 'ticker-inner' });
  // the hull figure is live (see shift.ts); the rest is flavour
  let shown = '';
  const paintTicker = () => {
    const h = hull.get();
    const text = h.toFixed(1), tank = Math.round(fuel.get());
    if (`${text}/${tank}` === shown) return;
    shown = `${text}/${tank}`;
    const state = h >= 70 ? 'ALL SYSTEMS NOMINAL' : h >= 35 ? 'HULL DAMAGE REPORTED' : 'WARNING · HULL CRITICAL';
    const msg = ` ◇ ${state} ◇ HULL INTEGRITY ${text}% ◇ SOLAR ARRAY ALIGNED ◇ COMMS LINK STABLE ◇ CREW: 04/04 ◇ FUEL RESERVE ${tank}% ◇ COURSE: 341.2° ◇ VELOCITY: 7.4 km/s ◇ `;
    tickerInner.textContent = msg.repeat(4);
  };
  paintTicker();
  bus.on((e) => { if (e.type === 'hull' || e.type === 'campaign-tick' || e.type === 'campaign') paintTicker(); });
  ticker.append(tickerInner);
  // one slim row: a rivet at each end of the ticker
  strip.append(el('span', { class: 'rivet' }), ticker, el('span', { class: 'rivet' }));
  return strip;
}

/* ------------------------------ SHARED PARTS ----------------------------- */
/**
 * Wrap each section heading together with the content under it, so the
 * panel can spread its sections evenly down the full height without ever
 * separating a heading from its controls.
 */
function spreadSections(panel: HTMLElement): HTMLElement {
  const kids = [...panel.children].filter((c) => !c.classList.contains('panel-header'));
  let group: HTMLElement | null = null;
  for (const kid of kids) {
    const start = kid.classList.contains('divider') || (kid as HTMLElement).dataset.section;
    if (!group || start) {
      // Stable id for the layout editor: an explicit name, else the heading.
      const id = (kid as HTMLElement).dataset.section ?? kid.querySelector('.div-label')?.textContent ?? `${panel.dataset.panelId}:top`;
      group = el('div', { class: 'panel-section', dataset: { sectionId: id } });
      panel.insertBefore(group, kid);
    }
    group.append(kid);
  }
  panel.classList.add('spread');
  return panel;
}

/** A status lamp that turns red and blinks fast while `event` is true. */
function alertLed(label: string, color: 'green' | 'amber', event: string): HTMLElement {
  const cell = led({ label, color: color as any });
  const dot = cell.querySelector('.led') as HTMLElement;
  bus.on((e) => {
    if (e.type !== event) return;
    const on = Boolean(e.value);
    cell.classList.toggle('c-red', on);
    cell.classList.toggle(`c-${color}`, !on);
    dot.classList.toggle('b-fast', on);
    dot.classList.toggle('b-off', !on);
  });
  return cell;
}

/** Show a status lamp's level: green steady, amber slow blink, red fast blink. */
function paintLamp(cell: HTMLElement, level: 'green' | 'amber' | 'red') {
  const dot = cell.querySelector('.led') as HTMLElement;
  for (const c of ['green', 'amber', 'red']) cell.classList.toggle(`c-${c}`, c === level);
  dot.classList.toggle('b-fast', level === 'red');
  dot.classList.toggle('b-slow', level === 'amber');
  dot.classList.toggle('b-off', level === 'green');
}

/** HORIZON status lamp: amber when the ship is off level, red when she is far off or worse (horizon.ts). */
function horizonLed(): HTMLElement {
  const cell = led({ label: 'HORIZON', color: 'green' });
  bus.on((e) => { if (e.type === 'horizon-level') paintLamp(cell, (['green', 'amber', 'red'] as const)[Math.min(2, Number(e.value))]); });
  return cell;
}

/** The FUEL gauge, with a flag on its dial while the autopilot makes her burn faster. */
function fuelGauge(): HTMLElement {
  const g = gauge({ label: 'FUEL', min: 0, max: 100, redline: 20, unit: '%', warnBelow: true, driver: () => fuel.get(), always: true });
  const flag = el('div', { class: 'fuel-burn', title: `Autopilot engaged: burning fuel ${AUTOPILOT_BURN} times as fast` }, [
    el('span', { class: 'fuel-burn-k', textContent: 'AUTOPILOT' }),
    el('span', { class: 'fuel-burn-v', textContent: `BURN ×${AUTOPILOT_BURN}` }),
  ]);
  g.querySelector('.gauge-needle-layer')!.before(flag);   // on the dial, under the needle
  const paint = () => g.classList.toggle('thirsty', fuel.thirsty());
  bus.on((e) => { if (e.type === 'campaign' || e.type === 'campaign-tick' || (e.type === 'button' && e.source === 'AUTOPILOT')) paint(); });
  paint();
  return g;
}

/** FUEL status lamp: amber from the gauge's red zone down, or when the tank will not last to port; red when it is dry. */
function fuelLed(): HTMLElement {
  const cell = led({ label: 'FUEL', color: 'green' });
  cell.classList.add('fuel-lamp');
  const paint = () => {
    const left = fuel.get();
    paintLamp(cell, throttles.dead || left < 1 ? 'red' : left <= 20 || fuel.toGo() > left + 0.5 ? 'amber' : 'green');
    cell.title = `Fuel ${Math.round(left)} %`;
  };
  bus.on((e) => { if (e.type === 'campaign' || e.type === 'campaign-tick') paint(); });
  paint();
  return cell;
}

/** HULL status lamp, driven by hull integrity: green ≥ 70 %, amber (slow blink)
    below, red (fast blink) under 35 % or while debris is striking the hull. */
function hullLed(): HTMLElement {
  const cell = led({ label: 'HULL', color: 'green' });
  let striking = false;
  const paint = () => {
    const h = hull.get();
    const level = striking || h < 35 ? 'red' : h < 70 ? 'amber' : 'green';
    paintLamp(cell, level);
    cell.title = `Hull integrity ${h.toFixed(1)}%`;
  };
  bus.on((e) => {
    if (e.type === 'hull-alert') { striking = Boolean(e.value); paint(); }
    if (e.type === 'hull') paint();
  });
  paint();
  return cell;
}

/** Training button that starts/cancels one fault (state is remembered). */
function faultTrigger(name: string, label: string, code: string, severity: string, scramble: () => void): HTMLElement {
  const btn = el('button', { class: `fault-item sev-${severity}`, type: 'button', role: 'menuitemcheckbox' } as any);
  btn.dataset.label = label;
  btn.dataset.fault = name;
  // a remembered fault above the operator's rank stays off: its panels are bolted shut
  let on = !isSafeMode() && persist.get<boolean>(`fault:${name}`, false) && isUnlocked(name as Pattern, service.xp()) && canBreakOut(name as Pattern);
  const paint = () => {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', String(on));
    btn.innerHTML = `<span class="fi-code">${code}</span><span class="fi-name">${label}</span><span class="fi-state">${on ? 'ACTIVE' : severity.toUpperCase()}</span>`;
  };
  paint();
  // Restore an unsolved fault after the trace chart has subscribed to the bus.
  if (on) queueMicrotask(() => bus.emit({ type: 'fault', source: name, value: true }));
  bus.on((e) => {
    if (e.type === 'fault-ended' && e.source === name) { on = false; paint(); }
    if (e.type === 'fault' && e.value && e.source !== name && on) { on = false; paint(); }
  });
  btn.addEventListener('click', () => {
    if (isSafeMode()) return;
    if (!on && !canBreakOut(name as Pattern)) { popLabel(btn, 'NO FUEL: THROTTLES DEAD'); return; }
    on = !on;
    persist.set(`fault:${name}`, on);
    sfx.warn();
    if (on) {
      screenFlash();
      endPractice();
      restoreControls(); // lights were out: controls back to their places before the fault moves them
      scramble();
    }
    paint();
    bus.emit({ type: 'fault', source: name, value: on });
  });
  return btn;
}

/** Training button that throws the artificial horizon far off level; it goes out once she is trimmed. */
function horizonTrigger(): HTMLElement {
  const btn = el('button', { class: 'fault-item sev-caution', type: 'button', role: 'menuitemcheckbox' } as any);
  const paint = () => {
    const on = isHorizonDrill();
    const locked = !horizonCleared();
    const need = RANKS[tileRank('HORIZON')].title;
    btn.classList.toggle('active', on);
    btn.classList.toggle('locked', locked);
    btn.disabled = locked;
    btn.dataset.clearance = locked ? need : '';
    btn.title = locked ? `Needs ${need} clearance` : '';
    btn.setAttribute('aria-checked', String(on));
    btn.innerHTML = `<span class="fi-code">I-2</span><span class="fi-name">MISALIGN HORIZON</span><span class="fi-state">${on ? 'ACTIVE' : 'CAUTION'}</span>`;
  };
  paint();
  bus.on((e) => { if (e.type === 'horizon-drill' || e.type === 'rank-filed') paint(); });
  btn.addEventListener('click', () => {
    if (isSafeMode()) return;
    if (throttles.dead) { popLabel(btn, 'NO FUEL: THROTTLES DEAD'); return; }
    const on = !isHorizonDrill();
    sfx.warn();
    if (on) { screenFlash(); cancelAllFaults(); endPractice(); }
    setHorizonDrill(on);
  });
  return btn;
}

/** Training button that runs a takeoff or landing for practice; the voyage is not touched. */
function maneuverTrigger(kind: Maneuver, code: string): HTMLElement {
  const btn = el('button', { class: 'fault-item sev-caution', type: 'button', role: 'menuitemcheckbox' } as any);
  const running = () => { const m = currentManeuver(); return Boolean(m?.training && m.kind === kind); };
  const paint = () => {
    const on = running();
    const locked = service.filedRank() < MANEUVER_RANK;
    const need = RANKS[MANEUVER_RANK].title;
    btn.classList.toggle('active', on);
    btn.classList.toggle('locked', locked);
    btn.disabled = locked;
    btn.dataset.clearance = locked ? need : '';
    btn.title = locked ? `Needs ${need} clearance` : '';
    btn.setAttribute('aria-checked', String(on));
    btn.innerHTML = `<span class="fi-code">${code}</span><span class="fi-name">${kind.toUpperCase()}</span><span class="fi-state">${on ? 'ACTIVE' : 'PRACTICE'}</span>`;
  };
  paint();
  bus.on((e) => { if (e.type === 'maneuver' || e.type === 'rank-filed') paint(); });
  btn.addEventListener('click', () => {
    if (running()) { abortManeuver(); return; }
    if (throttles.dead) { popLabel(btn, 'NO FUEL: THROTTLES DEAD'); return; }
    cancelAllFaults();
    flyManeuver(kind, true);
  });
  return btn;
}

/** A trigger that acts on the real voyage (the tank, where she is). `state` gives its label, whether it is lit and whether it is of no use now. */
function liveTrigger(code: string, name: string, severity: string, state: () => { text: string; active?: boolean; off: boolean }, act: () => void): HTMLElement {
  const btn = el('button', { class: `fault-item sev-${severity}`, type: 'button' });
  let shown = '';
  const paint = () => {
    const { text, active = false, off } = state();
    btn.classList.toggle('active', active);
    btn.disabled = off;
    if (text === shown) return;
    shown = text;
    btn.innerHTML = `<span class="fi-code">${code}</span><span class="fi-name">${name}</span><span class="fi-state">${text}</span>`;
  };
  paint();
  bus.on((e) => { if (e.type === 'campaign' || e.type === 'campaign-tick' || e.type === 'fault' || e.type === 'fault-ended') paint(); });
  btn.addEventListener('click', act);
  return btn;
}
/** Empties the tank, to see what happens without fuel. */
const drainTrigger = () => liveTrigger('I-5', 'EMPTY THE TANK', 'critical', () => ({
  text: throttles.dead ? 'ADRIFT' : fuel.get() <= 0 ? 'EMPTY' : `${Math.round(fuel.get())} %`, active: throttles.dead, off: fuel.get() <= 0,
}), () => { screenFlash(); drainFuel(); });
/** Fills it for nothing; adrift, it also puts her back on her lane. */
const fillTrigger = () => liveTrigger('I-5', 'FILL THE TANK', 'practice', () => {
  const full = fuel.get() >= 99.95 && !throttles.dead;
  return { text: full ? 'FULL' : 'FREE', off: full };
}, fillFuel);
/** Straight to the end of the lane, or of the plotted course; on a rescue, to the ship in need. */
const teleportTrigger = () => liveTrigger('VI-2', 'TELEPORT', 'practice', () => {
  const to = teleportTo();
  const nowhere = (campaign.ship().at && !campaign.ship().course) || campaign.ship().detour?.leg === 'hold';
  return { text: to ? teleportShip() ?? planet(to).name : nowhere ? 'NO COURSE' : 'TASK RUNNING', off: !to };
}, () => { screenFlash(); teleport(); });

/** Another ship runs out of fuel now, instead of waiting for it to happen. */
const distressTrigger = () => liveTrigger('VI-2b', 'DISTRESS CALL', 'practice', () => {
  const call = distressCall();
  return { text: call ? call.name : 'READY', off: Boolean(call) };
}, testDistress);

/** Credits given and taken, for nothing. BROKE takes the lot. */
function moneyTrigger(): HTMLElement {
  const balance = el('span', { class: 'tm-balance' });
  const key = (text: string, title: string, amount: () => number) => {
    const b = el('button', { class: 'tm-key', type: 'button', textContent: text, title });
    b.addEventListener('click', () => {
      const n = amount();
      if (n > 0) wallet.add(n, 'test'); else wallet.spend(Math.min(wallet.get(), -n), 'test');
      sfx.tick();
    });
    return b;
  };
  const takes = [key('BROKE', 'Take every credit', () => -wallet.get()), key('−$100', 'Take $100, or what is left', () => -100)];
  const row = el('div', { class: 'trig-money' }, [balance, ...takes, key('+$100', 'Add $100', () => 100), key('+$1,000', 'Add $1,000', () => 1000)]);
  const paint = () => {
    balance.textContent = formatCredits(wallet.get());
    takes.forEach((b) => { b.disabled = wallet.get() <= 0; });
  };
  paint();
  bus.on((e) => { if (e.type === 'wallet') paint(); });
  return row;
}

/** One rank down or up. Not during a shift, a task, a manoeuvre or a horizon drill: the panels in use could be bolted shut. */
function rankTrigger(): HTMLElement {
  const name = el('span', { class: 'tm-balance' });
  const busy = () => isShiftRunning() || isFaultActive() || Boolean(currentManeuver()) || isHorizonDrill();
  const key = (text: string, label: string, step: number) => {
    const b = el('button', { class: 'tm-key', type: 'button', textContent: text, ariaLabel: label } as any) as HTMLButtonElement;
    b.addEventListener('click', () => {
      if (busy()) { paint(); return; }
      service.setRank(service.rank() + step);
      sfx.tick();
    });
    return b;
  };
  const down = key('− RANK', 'One rank down', -1);
  const up = key('+ RANK', 'One rank up', 1);
  const paint = () => {
    const r = service.rank(), locked = busy();
    name.textContent = RANKS[r].title;
    down.disabled = locked || r === 0;
    up.disabled = locked || r === RANKS.length - 1;
    down.title = locked ? 'Finish what is running first' : r > 0 ? `Down to ${RANKS[r - 1].title}` : 'Lowest rank';
    up.title = locked ? 'Finish what is running first' : r < RANKS.length - 1 ? `Up to ${RANKS[r + 1].title}` : 'Highest rank';
  };
  paint();
  bus.on((e) => { if (['shift', 'xp', 'rank-filed', 'fault-started', 'fault-ended', 'maneuver', 'horizon-drill'].includes(e.type)) paint(); });
  return el('div', { class: 'trig-money' }, [name, down, up]);
}

/** Right-edge tab (same look as the left ones) that switches the layout edit mode on and off. Key: E. */
function createEditTab(): HTMLElement {
  const tab = el('button', { class: 'side-handle edit-tab', type: 'button', ariaLabel: 'Toggle layout edit mode (E)' } as any, [
    el('span', { class: 'guide-handle-label', textContent: 'EDIT' }),
    el('span', { class: 'guide-handle-key', textContent: 'E' }),
  ]);
  const toggle = () => {
    const on = !isEditingLayout();
    setEditingLayout(on);
    sfx.slide(on);
    if (on) {
      // put the manual and any open drawer away (then let their handles show again)
      bus.emit({ type: 'side-drawer', source: 'edit', value: true });
      bus.emit({ type: 'side-drawer', source: 'edit', value: false });
    }
  };
  tab.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => {
    const typing = (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]');
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'e') toggle();
  });
  bus.on((e) => { if (e.type === 'layout-edit') tab.classList.toggle('active', Boolean(e.value)); });
  return tab;
}

/** Left-edge tray holding the training triggers. Dev server only. Locked on shift. */
function createTriggersDrawer(groups: { title: string; caption: string; items: HTMLElement[]; live?: boolean /* works on shift and in safe mode */ }[]): HTMLElement {
  const d = createSideDrawer({
    id: 'triggers', label: 'DEV CONTROLS', key: 'D', ariaLabel: 'Dev controls',
  });
  d.tray.append(el('div', { class: 'side-head' }, [
    el('span', { class: 'side-title', textContent: 'DEV CONTROLS' }),
    el('span', { class: 'side-sub', textContent: 'Start one fault by hand to practise its procedure' }),
  ]));
  d.tray.append(safeModeSwitch());
  for (const g of groups) {
    d.tray.append(el('section', { class: `trig-group${g.live ? ' live' : ''}` }, [
      el('div', { class: 'trig-group-head' }, [
        el('span', { class: 'trig-group-title', textContent: g.title }),
        el('span', { class: 'trig-group-cap', textContent: g.caption }),
      ]),
      ...g.items,
    ]));
  }
  d.tray.append(el('div', { class: 'trig-lock', textContent: 'LOCKED · ON SHIFT' }));
  // the handle glows red while a training fault is running
  const items = groups.flatMap((g) => g.items);
  const paint = () => d.root.classList.toggle('active', items.some((i) => i.classList.contains('active')));
  new MutationObserver(paint).observe(d.tray, { subtree: true, attributes: true, attributeFilter: ['class'] });
  paint();
  // starting a fault closes the tray so the console is in view
  items.forEach((i) => i.addEventListener('click', () => { if (i.classList.contains('active')) d.setOpen(false); }));
  return d.root;
}

/** SAFE MODE: while lit, no fault starts anywhere (shift, training or crew watch). Works on shift too. */
function safeModeSwitch(): HTMLElement {
  const btn = el('button', { class: 'safe-mode-btn', type: 'button' });
  const state = el('span', { class: 'sm-state' });
  btn.append(
    el('span', { class: 'sm-lamp' }),
    el('span', { class: 'sm-text' }, [
      el('span', { class: 'sm-title', textContent: 'SAFE MODE' }),
      el('span', { class: 'sm-sub', textContent: 'No faults, no horizon drift while this is on' }),
    ]),
    state,
  );
  const paint = () => {
    const on = isSafeMode();
    btn.setAttribute('aria-pressed', String(on));
    state.textContent = on ? 'ON' : 'OFF';
    document.body.classList.toggle('safe-mode', on);
  };
  btn.addEventListener('click', () => {
    setSafeMode(!isSafeMode());
    if (isSafeMode()) sfx.toggleOn(); else sfx.toggleOff();
  });
  bus.on((e) => { if (e.type === 'safe-mode') paint(); });
  paint();
  return btn;
}

/** One short red flash over the whole screen. */
function screenFlash() {
  const flash = el('div', { class: 'screen-flash' });
  flash.addEventListener('animationend', () => flash.remove());
  document.body.append(flash);
}

/** Restyle a push button as a backlit split-legend switch with a lamp row. */
function masterKorry(btn: HTMLElement, indicator: string): HTMLElement {
  btn.classList.add('mb-korry');
  btn.querySelector('.face')?.append(el('span', { class: 'korry-ind', textContent: indicator }));
  return btn;
}
/** Restyle a push button as a mushroom-head emergency button. */
function masterDome(btn: HTMLElement): HTMLElement {
  btn.classList.add('mb-dome');
  return btn;
}
function divider(label: string): HTMLElement {
  const d = el('div', { class: 'divider' });
  d.append(el('span', { class: 'div-line' }), el('span', { class: 'div-label', textContent: label }), el('span', { class: 'div-line' }));
  return d;
}

/* ------------------------------ BOOT ------------------------------------- */
app.appendChild(makeConsole());
// Fault controller feedback: the console alarm and impacts.
bus.on((e) => {
  if (e.type === 'alarm') document.querySelector('.console')?.classList.toggle('alarm', Boolean(e.value));
  if (e.type === 'impact') {
    const c = document.querySelector('.console') as HTMLElement | null;
    if (c && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // transform-only shudder via the Web Animations API: no class toggle, no forced reflow
      c.animate([
        { transform: 'translate(0, 0)' },
        { transform: 'translate(-4px, 2px) rotate(-0.15deg)', offset: 0.15 },
        { transform: 'translate(3px, -2px) rotate(0.1deg)', offset: 0.35 },
        { transform: 'translate(-2px, 1px)', offset: 0.55 },
        { transform: 'translate(1px, 0)', offset: 0.75 },
        { transform: 'translate(0, 0)' },
      ], { duration: 380, easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)' });
    }
    sfx.clunk();
    window.setTimeout(() => sfx.clunk(), 90);
  }
});
if (persist.get('ship:online', false)) {
  state.online = true;
  state.power = 100;
  shipStatus('ONLINE');
}
export const guidebook = createGuidebook();

// Manual location hints: slide the book away, then spotlight the control.
bus.on((e) => {
  if (e.type !== 'locate') return;
  const name = String(e.source);
  const found = findControl(name, String(e.value ?? ''));
  if (!found) return;
  guidebook.close();
  window.setTimeout(() => spotlight(found.target, name, found.section), 380);
});
document.body.appendChild(guidebook.root);
if (triggersDrawer) document.body.appendChild(triggersDrawer);
document.body.appendChild(statsDrawer);
document.body.appendChild(repairsDrawer);
document.body.appendChild(navDrawer);
document.body.appendChild(crewDrawer);
initFaultFx();
initFeedback();
initCabin();
initCrew();
initClearance();
initPromotion();
initCampaign();
initEnding();
initContact();
initHelm();
document.body.appendChild(createEditTab());
document.body.append(...createWorkspaceTab());
// a side drawer opening puts the manual away
bus.on((e) => { if (e.type === 'side-drawer' && e.value) guidebook.close(); });

// clock
function pad(n: number) { return String(n).padStart(2, '0'); }
function tickClock() {
  const d = new Date();
  clockEl.textContent = `T+ ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} UTC`;
}
tickClock();
setInterval(tickClock, 1000);

// FPS meter beside the clock: counts frames, writes the number twice a second.
{
  const fpsEl = document.querySelector<HTMLElement>('#fps')!;
  let frames = 0;
  let since = performance.now();
  const count = (now: number) => {
    frames++;
    const dt = now - since;
    if (dt >= 500) {
      const fps = Math.round((frames * 1000) / dt);
      fpsEl.textContent = `${String(fps).padStart(3, ' ')} FPS`;
      fpsEl.dataset.level = fps >= 50 ? 'good' : fps >= 30 ? 'fair' : 'poor';
      frames = 0;
      since = now;
    }
    requestAnimationFrame(count);
  };
  fpsEl.textContent = '  - FPS';
  requestAnimationFrame(count);
}

// simulate telemetry drift + smoothing
setInterval(() => {
  // ease actual thrust toward target
  state.thrust += (state.targetThrust - state.thrust) * 0.06;
  // temperature responds to thrust (+ extra heat during a core overheat)
  const targetTemp = Math.min(200, 40 + state.thrust * 1.4 + core.heat + (Math.random() - 0.5) * 3);
  // during an overheat: climbs briskly, cools slowly enough to watch the needle
  state.temp += (targetTemp - state.temp) * (core.slow ? (targetTemp > state.temp ? 0.02 : 0.006) : 0.05);
  core.temp = state.temp;
  // power fluctuates once online
  if (state.online) state.power = 92 + Math.sin(Date.now() / 500) * 4 + (Math.random() - 0.5) * 2;
}, 80);

// BOOST during an overheat throws a burst of heat at the core
bus.on((e) => { if (e.type === 'core-kick') state.temp = Math.min(200, state.temp + Number(e.value)); });

// on ignition, cycle status through boot phases
bus.on((e) => {
  if (e.type === 'ignition' && e.source === 'IGNITION' && e.value === 'START' && !isFaultActive()) {
    const seq = ['BOOT', 'CHECK', 'ARM', 'READY', 'ONLINE'];
    seq.forEach((s, i) => setTimeout(() => shipStatus(s), i * 350));
  }
});

// Prime AudioContext on first user gesture (browser policy)
window.addEventListener('pointerdown', () => sfx.beep(), { once: true });

// The console is built: finish the boot screen and fade it out.
dismissBoot();
