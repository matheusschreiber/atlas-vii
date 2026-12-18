import './style.css';
import { sfx } from './sfx';
import { createSettingsMenu } from './settings';
import { initLayout } from './layout';
import { el, bus } from './utils';
import { persist } from './persist';
import { core, fuelSensor, isFaultActive, radarThreat, traceFault } from './faults';
import {
  pushButton, toggle, knob, lever, radioGroup, gauge, led, segmentDisplay, ignitionKey,
  controls,
} from './widgets';
import { createGuidebook } from './guidebook';
import { findControl, spotlight } from './locate';

const app = document.querySelector<HTMLDivElement>('#app')!;

/* Simulated telemetry values — drive gauges/displays with a bit of drift so
   the panel feels alive even without user input. */
const state = {
  power: 0,          // 0-100 — main system power
  thrust: 0,         // set by throttle lever
  targetThrust: 0,
  altitude: 12500,
  fuel: 88,
  temp: 42,
  online: false,
};

let clockEl: HTMLElement;
let altSeg: HTMLElement & { setText?: (s: string) => void };
let fuelSeg: HTMLElement & { setText?: (s: string) => void };
let statusSeg: HTMLElement & { setText?: (s: string) => void };

function makeConsole() {
  const console_ = el('div', { class: 'console' });

  const topBar = el('div', { class: 'top-bar' }, [
    el('div', { class: 'brand' }, [
      el('span', { class: 'brand-name', textContent: 'ATLAS-VII' }),
      el('span', { class: 'brand-sub', textContent: 'COMMAND CONSOLE' }),
    ]),
    el('div', { class: 'clock-group' }, [
      el('div', { class: 'clock', id: 'clock' }),
      el('div', { class: 'clock fps-meter', id: 'fps', title: 'Frames per second' }),
    ]),
    el('div', { class: 'top-actions' }),
  ]);
  clockEl = topBar.querySelector('#clock') as HTMLElement;
  const actions = topBar.querySelector('.top-actions') as HTMLElement;
  // Test triggers for the trace faults (manual chapter II). Each one flashes
  // the screen and knocks its procedure's controls out of position, so the
  // operator has to work through the manual entry to clear it.
  const sawBtn = faultTrigger('sawtooth', 'SAWTOOTH', 'II-1', 'caution', () => {
    controls.get('lever:MIX')?.(78);
    controls.get('btn:AUTOPILOT')?.(false);
  });
  const flatBtn = faultTrigger('flatline', 'FLATLINE', 'II-2', 'caution', () => {
    controls.get('radio:BAND')?.(0); // VHF
    controls.get('btn:DECODE')?.(false);
    controls.get('btn:RELAY')?.(false);
  });
  const hullBtn = faultTrigger('spikes', 'HULL STRIKE', 'II-3', 'critical', () => {
    controls.get('tog:SHIELDS')?.(false);
    controls.get('tog:CLOAK')?.(false);
    controls.get('lever:MAIN')?.(65);
    controls.get('btn:PRIORITY')?.(false);
    controls.get('lever:RCS')?.(10);
    controls.get('btn:TRACK')?.(false);
  });
  const oscBtn = faultTrigger('oscillation', 'RESONANCE', 'II-4', 'critical', () => {
    controls.get('btn:NARROW')?.(false);
    controls.get('lever:AUX')?.(70);
    controls.get('knob:FINE TUNE')?.(0);
    controls.get('tog:GRAV GEN')?.(true);
    controls.get('radio:FLIGHT MODE')?.(2); // CRUISE
  });
  const driftBtn = faultTrigger('drift', 'DRIFT', 'II-5', 'caution', () => {
    controls.get('ign:IGNITION')?.(2);      // ON
    controls.get('ign:AUX IGNITION')?.(0);  // OFF: must be turned through to START
  });
  const heatBtn = faultTrigger('overheat', 'OVERHEAT', 'III-1', 'critical', () => {
    controls.get('lever:MAIN')?.(70);
    controls.get('lever:MIX')?.(70);
    controls.get('tog:SHIELDS')?.(true);
  });
  const radBtn = faultTrigger('radiation', 'RADIATION', 'III-2', 'critical', () => {
    controls.get('tog:LIFE SUPP')?.(false);
    controls.get('btn:ABORT')?.(false);
    controls.get('knob:RF GAIN')?.(80);
  });
  const fuelBtn = faultTrigger('fuel', 'FUEL MISMATCH', 'III-3', 'caution', () => {
    controls.get('radio:ROUTE')?.(2);        // AUTO
    controls.get('ign:AUX IGNITION')?.(2);   // ON
  });
  const colBtn = faultTrigger('collision', 'COLLISION', 'III-4', 'critical', () => {
    controls.get('radar:on')?.(false);
    controls.get('btn:SCAN')?.(false);
    controls.get('btn:AUTOPILOT')?.(true);
    controls.get('lever:RCS')?.(15);
    controls.get('radio:FLIGHT MODE')?.(2); // CRUISE
  });
  actions.append(
    faultMenu('TRACES', 'Manual ch. II · Signal trace patterns', [sawBtn, flatBtn, hullBtn, oscBtn, driftBtn]),
    faultMenu('FAILURES', 'Manual ch. III · Failure procedures', [heatBtn, radBtn, fuelBtn, colBtn]),
    createSettingsMenu(),
  );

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

  // Radios stacked
  panel.append(divider('SELECTORS'));
  const radioRow = el('div', { class: 'row' });
  radioRow.append(
    radioGroup({
      label: 'BAND',
      options: ['VHF', 'UHF', 'HF', 'SATCOM'],
      initial: 1,
    }),
    radioGroup({
      label: 'CHANNEL',
      options: ['CH 01', 'CH 02', 'CH 03', 'CH 04'],
      initial: 0,
    }),
  );
  panel.append(radioRow);

  // Knobs
  panel.append(divider('TUNING'));
  const knobRow = el('div', { class: 'row knob-row' });
  knobRow.append(
    knob({ label: 'VOLUME', min: 0, max: 100, initial: 45 }),
    knob({ label: 'SQUELCH', min: 0, max: 10, steps: 11, initial: 3 }),
    knob({ label: 'FINE TUNE', min: -50, max: 50, initial: 0, unit: '' }),
    knob({ label: 'RF GAIN', min: 0, max: 100, initial: 62 }),
  );
  panel.append(knobRow);

  // Segment display for frequency + LEDs
  panel.append(divider('SIGNAL'));
  const sigRow = el('div', { class: 'row seg-row' });
  const signalStack = el('div', { class: 'signal-stack' });
  const freq = segmentDisplay('118.500', 'FREQUENCY MHz');
  const signalQuality = segmentDisplay('82', 'SIGNAL %') as HTMLElement & { setText?: (s: string) => void };
  bus.on((e) => {
    if (e.type !== 'signal') return;
    signalQuality.setText?.(e.value == null ? '82' : String(e.value).padStart(2, '0'));
    signalQuality.classList.toggle('fault-msg', e.value != null);
  });
  signalStack.append(freq, signalQuality);
  sigRow.append(signalStack);
  const ledCol = el('div', { class: 'led-col' });
  ledCol.append(
    led({ label: 'TX', color: 'red', blink: 'fast', on: false }),
    led({ label: 'RX', color: 'green', blink: 'pulse' }),
    led({ label: 'LOCK', color: 'amber' }),
    led({ label: 'ENC', color: 'blue', blink: 'slow' }),
  );
  sigRow.append(ledCol);
  panel.append(sigRow);

  // Push buttons
  panel.append(divider('MODES'));
  const btnRow = el('div', { class: 'row btn-row wrap modes-row' });
  btnRow.append(
    pushButton({ label: 'AUTO', color: 'green', size: 'md' }),
    pushButton({ label: 'MANUAL', color: 'amber', size: 'md' }),
    pushButton({ label: 'MUTE', color: 'blue', size: 'md', latching: true }),
    pushButton({ label: 'SCAN', color: 'white', size: 'md', latching: true }),
    pushButton({ label: 'HAIL', color: 'green', size: 'md' }),
    pushButton({ label: 'JAM', color: 'red', size: 'md', danger: true }),
    pushButton({ label: 'RELAY', color: 'blue', size: 'md', latching: true }),
    pushButton({ label: 'TRACK', color: 'amber', size: 'md', latching: true }),
    pushButton({ label: 'DECODE', color: 'green', size: 'md', latching: true }),
    pushButton({ label: 'PRIORITY', color: 'red', size: 'md', latching: true }),
    pushButton({ label: 'BEACON', color: 'amber', size: 'md', latching: true }),
    pushButton({ label: 'NARROW', color: 'white', size: 'md', latching: true }),
  );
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
    gauge({ label: 'POWER', min: 0, max: 100, redline: 92, unit: '%', driver: () => state.power }),
    gauge({ label: 'FUEL', min: 0, max: 100, redline: 20, unit: '%', warnBelow: true, driver: () => Math.max(0, Math.min(100, state.fuel + fuelSensor.offset)) }),
  );
  panel.append(gaugeRow);

  // Segmented telemetry
  panel.append(divider('DISPLAYS'));
  const segRow = el('div', { class: 'row seg-row' });
  altSeg = segmentDisplay('12500', 'ALTITUDE m') as any;
  fuelSeg = segmentDisplay('88', 'FUEL %') as any;
  statusSeg = segmentDisplay('STANDBY', 'STATUS') as any;
  segRow.append(altSeg, fuelSeg, statusSeg);
  panel.append(segRow);

  // Throttles and master controls: separate sections that sit side by side
  // when they share a row (see .panel.spread in style.css).
  const throttleBay = el('div', { class: 'control-bay throttle-bay', dataset: { section: 'THROTTLES' } });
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
  const masterBay = el('div', { class: 'control-bay master-bay', dataset: { section: 'MASTER' } });
  masterBay.append(divider('MASTER'));
  const masterRow = el('div', { class: 'row master-row' });
  masterRow.append(
    ignitionKey(() => {
      state.online = true;
      state.power = 100;
      persist.set('ship:online', true);
      statusSeg.setText?.('ONLINE');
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
    masterKorry(pushButton({
      label: 'LAND',
      color: 'blue',
      size: 'lg',
      shape: 'square',
      latching: true,
    }), 'ARMED'),
  );
  masterBay.append(masterRow);
  panel.append(masterBay);

  // Flight mode selector
  panel.append(divider('NAVIGATION'));
  const flightModeRow = el('div', { class: 'flight-mode-row' });
  flightModeRow.append(globeDisplay(), radioGroup({
    label: 'FLIGHT MODE',
    options: ['LAUNCH', 'ORBIT', 'CRUISE', 'REENTRY', 'DOCK'],
    initial: 2,
  }), radarDisplay());
  panel.append(flightModeRow);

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
  const keypadRow = el('div', { class: 'keypad-row' });
  const keypadBay = el('div', { class: 'keypad-bay' });
  const keypadDisplay = segmentDisplay('------', 'ENTRY') as HTMLElement & { setText?: (s: string) => void };
  keypadDisplay.classList.add('keypad-display');
  keypadBay.append(keypadDisplay);
  const grid = el('div', { class: 'keypad' });
  const keys = ['1','2','3','4','5','6','7','8','9','*','0','#'];
  let keypadValue = '';
  keys.forEach((k) => {
    grid.append(pushButton({
      label: k,
      color: 'white',
      size: 'sm',
      shape: 'square',
      onPress: (pressed) => {
        if (!pressed) return;
        if (k === '*') keypadValue = keypadValue.slice(0, -1);
        else if (k === '#') keypadValue = '';
        else keypadValue += k;
        keypadDisplay.setText?.(keypadValue || '------');
      },
    }));
  });
  const keypadActions = el('div', { class: 'keypad-actions' });
  const eraseButton = pushButton({
    label: 'ERASE',
    color: 'red',
    size: 'sm',
    shape: 'square',
    onPress: (pressed) => {
      if (!pressed) return;
      keypadValue = '';
      keypadDisplay.setText?.('------');
    },
  });
  eraseButton.classList.add('keypad-action');
  const sendButton = pushButton({
    label: 'SEND',
    color: 'green',
    size: 'sm',
    shape: 'square',
    onPress: (pressed) => {
      if (!pressed) return;
      const sentValue = keypadValue || '------';
      bus.emit({ type: 'keypad-send', source: 'keypad', value: keypadValue });
      keypadDisplay.setText?.('SENT');
      setTimeout(() => {
        if (keypadDisplay.textContent?.includes('SENT')) keypadDisplay.setText?.(sentValue);
      }, 900);
    },
  });
  sendButton.classList.add('keypad-action');
  keypadActions.append(eraseButton, sendButton);
  grid.append(keypadActions);
  keypadBay.append(grid);
  const auxBay = el('div', { class: 'aux-bay' });
  auxBay.append(
    el('div', { class: 'aux-bay-title', textContent: 'AUX LINK' }),
    radioGroup({
      label: 'ROUTE',
      options: ['LOCAL', 'REMOTE', 'AUTO'],
      initial: 2,
    }),
    led({ label: 'LINK READY', color: 'green', blink: 'pulse' }),
  );
  keypadRow.append(keypadBay, auxBay);
  panel.append(keypadRow);

  // Status LEDs
  panel.append(divider('STATUS'));
  const ledStrip = el('div', { class: 'row led-strip' });
  ledStrip.append(
    led({ label: 'O2', color: 'green', blink: 'pulse' }),
    led({ label: 'H2O', color: 'green' }),
    led({ label: 'PRESS', color: 'green' }),
    hullLed(),
    alertLed('THRM', 'green', 'core-alert'),
    alertLed('RAD', 'green', 'rad-alert'),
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
  /** Collision contact (III-4): drawn every frame from the fault controller. */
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
  power.addEventListener('click', () => {
    radarOn = !radarOn;
    persist.set('radar:on', radarOn);
    if (radarOn) sfx.toggleOn(); else sfx.toggleOff();
    applyPower();
    bus.emit({ type: 'radar', source: 'radar', value: radarOn });
  });
  applyPower();
  // Only the collision contact (III-4) needs drawing per frame; it returns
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
  screen.append(svg, meridianSvg);
  root.append(header, screen);

  const planets = [
    { name: 'EARTH', colors: ['#285c58', '#123638', '#061313'] },
    { name: 'MARS', colors: ['#8b4936', '#4f211d', '#170d0d'] },
    { name: 'LUNA', colors: ['#777c78', '#3c4442', '#101515'] },
    { name: 'JUPITER', colors: ['#9b7652', '#5d4432', '#1b1512'] },
  ];
  const gradientStops = [...svg.querySelectorAll<SVGStopElement>('#globeSurface stop')];
  let planetIndex = 0;
  const setPlanet = (index: number) => {
    planetIndex = (index + planets.length) % planets.length;
    const planet = planets[planetIndex];
    planetName.textContent = planet.name;
    gradientStops.forEach((stop, stopIndex) => stop.setAttribute('stop-color', planet.colors[stopIndex]));
  };
  previous.addEventListener('click', () => { setPlanet(planetIndex - 1); persist.set('globe:planet', planetIndex); });
  next.addEventListener('click', () => { setPlanet(planetIndex + 1); persist.set('globe:planet', planetIndex); });
  setPlanet(persist.get('globe:planet', 0));

  // Power switch, like the radar's (state is remembered).
  let globeOn = persist.get('globe:on', true);
  const applyPower = () => {
    root.classList.toggle('off', !globeOn);
    power.classList.toggle('on', globeOn);
    (power.querySelector('.radar-power-txt') as HTMLElement).textContent = globeOn ? 'ON' : 'OFF';
  };
  controls.set('globe:on', (v) => { if (Boolean(v) !== globeOn) power.click(); });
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
    if ((!globeOn && lastSpin) || now - lastSpin < 32) return;
    lastSpin = now;
    rotation = now * 0.00072;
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
    el('span', { textContent: 'ALTITUDE HISTORY' }),
  ]);
  const readout = el('span', { class: 'time-series-readout', textContent: '12,500 m' });
  const controls = el('div', { class: 'time-series-controls' });
  const speedOptions = [
    { label: 'SLOW', value: 0.08 },
    { label: '.25X', value: 0.25 },
    { label: '.5X', value: 0.5 },
    { label: '.75X', value: 0.75 },
    { label: '1X', value: 1 },
    { label: 'FAST', value: 2 },
  ];
  let speed = persist.get('trace:speed', 1);
  let paused = persist.get('trace:hold', false);
  const speedButtons = speedOptions.map((option) => {
    const button = el('button', { class: `trace-speed${option.value === speed ? ' active' : ''}`, type: 'button', textContent: option.label });
    button.addEventListener('click', () => {
      speed = option.value;
      paused = false;
      persist.set('trace:speed', speed);
      persist.set('trace:hold', false);
      speedButtons.forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
      holdButton.classList.remove('active');
    });
    controls.append(button);
    return button;
  });
  const holdButton = el('button', { class: 'trace-speed', type: 'button', textContent: 'HOLD' });
  holdButton.classList.toggle('active', paused);
  holdButton.addEventListener('click', () => {
    paused = !paused;
    persist.set('trace:hold', paused);
    holdButton.classList.toggle('active', paused);
  });
  controls.append(holdButton, readout);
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

  const altitudeSignal = () => Math.max(0.08, Math.min(0.92, (state.altitude - 10000) / 5000));
  const values = Array.from({ length: 60 }, () => altitudeSignal());
  let signal = altitudeSignal();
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
    if (traceFault.pattern === 'overheat' || traceFault.pattern === 'radiation' || traceFault.pattern === 'fuel' || traceFault.pattern === 'collision') return normal;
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
      // altitude bleed: the line keeps its texture but sinks steadily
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

  const render = () => {
    if (paused) {
      requestAnimationFrame(render);
      return;
    }
    signal += (target - signal) * 0.12;
    target += (altitudeSignal() - target) * 0.018;
    sampleAccumulator += speed;
    const sampled = sampleAccumulator >= 1;
    while (sampleAccumulator >= 1) {
      // Nominal trace: slow drift + medium wobble + fine grain, so a dead
      // flatline (II-2) is unmistakable next to it.
      sampleIndex++;
      const wander =
        0.07 * Math.sin(sampleIndex * 0.021) +
        0.04 * Math.sin(sampleIndex * 0.067 + 1.3) +
        0.022 * Math.sin(sampleIndex * 0.19 + 0.4) +
        (Math.random() - 0.5) * 0.04;
      values.push(faultSample(signal + wander));
      values.shift();
      sampleAccumulator -= 1;
    }
    if (sampled) {
      const points = values.map((value, index) => `${((index / (values.length - 1)) * 360).toFixed(1)},${(102 - Math.max(0.04, Math.min(0.96, value)) * 92).toFixed(1)}`).join(' ');
      trace.setAttribute('points', points);
      glow.setAttribute('points', points);
    }
    const reading = `${Math.round(10000 + signal * 5000).toLocaleString()} m`;
    if (reading !== readout.textContent) readout.textContent = reading;
    requestAnimationFrame(render);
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
  const msg = ' ◇ ALL SYSTEMS NOMINAL ◇ HULL INTEGRITY 98.4% ◇ SOLAR ARRAY ALIGNED ◇ COMMS LINK STABLE ◇ CREW: 04/04 ◇ FUEL RESERVE 88% ◇ COURSE: 341.2° ◇ VELOCITY: 7.4 km/s ◇ ';
  tickerInner.textContent = msg.repeat(4);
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

/** HULL status lamp: amber slow blink normally, red fast blink during a hull strike. */
function hullLed(): HTMLElement {
  const cell = led({ label: 'HULL', color: 'amber', blink: 'slow' });
  const dot = cell.querySelector('.led') as HTMLElement;
  bus.on((e) => {
    if (e.type !== 'hull-alert') return;
    const on = Boolean(e.value);
    cell.classList.toggle('c-red', on);
    cell.classList.toggle('c-amber', !on);
    dot.classList.toggle('b-fast', on);
    dot.classList.toggle('b-slow', !on);
  });
  return cell;
}

/** Top-bar test button that starts/cancels one trace fault (state is remembered). */
function faultTrigger(name: string, label: string, code: string, severity: string, scramble: () => void): HTMLElement {
  const btn = el('button', { class: `fault-item sev-${severity}`, type: 'button', role: 'menuitemcheckbox' } as any);
  btn.dataset.label = label;
  let on = persist.get(`fault:${name}`, false);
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
    on = !on;
    persist.set(`fault:${name}`, on);
    sfx.warn();
    if (on) {
      screenFlash();
      scramble();
    }
    paint();
    bus.emit({ type: 'fault', source: name, value: on });
  });
  return btn;
}

/** A top-bar dropdown that holds a group of fault triggers. */
function faultMenu(title: string, caption: string, items: HTMLElement[]): HTMLElement {
  const root = el('div', { class: 'fault-menu' });
  const toggle = el('button', { class: 'chip-btn fault-menu-btn', type: 'button', ariaHasPopup: 'menu' } as any);
  const panel = el('div', { class: 'fault-menu-panel', role: 'menu' } as any);
  panel.append(el('div', { class: 'fm-caption', textContent: caption }), ...items);
  root.append(toggle, panel);

  const paint = () => {
    const active = items.find((i) => i.classList.contains('active'));
    root.classList.toggle('active', Boolean(active));
    toggle.innerHTML = `<span class="fm-warn">⚠</span> ${title}${active ? ` <span class="fm-active">· ${active.dataset.label}</span>` : ''} <span class="fm-caret">▾</span>`;
  };
  paint();
  new MutationObserver(paint).observe(panel, { subtree: true, attributes: true, attributeFilter: ['class'] });

  const setOpen = (open: boolean) => {
    root.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) document.querySelectorAll('.fault-menu.open').forEach((m) => { if (m !== root) m.classList.remove('open'); });
  };
  toggle.addEventListener('click', (ev) => { ev.stopPropagation(); setOpen(!root.classList.contains('open')); });
  // choosing an item closes the menu
  items.forEach((i) => i.addEventListener('click', () => setOpen(false)));
  document.addEventListener('pointerdown', (ev) => { if (!root.contains(ev.target as Node)) setOpen(false); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') setOpen(false); });
  return root;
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
// Fault controller feedback: STATUS display messages and the console alarm.
bus.on((e) => {
  if (e.type === 'status') {
    const text = e.value as string | null;
    statusSeg.setText?.(text ?? (state.online ? 'ONLINE' : 'STANDBY'));
    statusSeg.classList.toggle('fault-msg', !!text && text !== 'NOMINAL');
  }
  if (e.type === 'alarm') document.querySelector('.console')?.classList.toggle('alarm', Boolean(e.value));
  if (e.type === 'impact') {
    const c = document.querySelector('.console') as HTMLElement | null;
    if (c) {
      c.classList.remove('impact');
      void c.offsetWidth;
      c.classList.add('impact');
    }
    sfx.clunk();
    window.setTimeout(() => sfx.clunk(), 90);
  }
});
if (persist.get('ship:online', false)) {
  state.online = true;
  state.power = 100;
  statusSeg.setText?.('ONLINE');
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
  // fuel slowly decreases while thrusting
  if (state.online) state.fuel = Math.max(0, state.fuel - state.thrust * 0.0004);
  // power fluctuates once online
  if (state.online) state.power = 92 + Math.sin(Date.now() / 500) * 4 + (Math.random() - 0.5) * 2;
  altSeg.setText?.(String(Math.round(state.altitude + Math.sin(Date.now() / 900) * 40)));
  fuelSeg.setText?.(state.fuel.toFixed(1));
}, 80);

// BOOST during an overheat throws a burst of heat at the core
bus.on((e) => { if (e.type === 'core-kick') state.temp = Math.min(200, state.temp + Number(e.value)); });

// on ignition, cycle status through boot phases
bus.on((e) => {
  if (e.type === 'ignition' && e.source === 'IGNITION' && e.value === 'START' && !isFaultActive()) {
    const seq = ['BOOT', 'CHECK', 'ARM', 'READY', 'ONLINE'];
    seq.forEach((s, i) => setTimeout(() => statusSeg.setText?.(s), i * 350));
  }
});

// Prime AudioContext on first user gesture (browser policy)
window.addEventListener('pointerdown', () => sfx.beep(), { once: true });
