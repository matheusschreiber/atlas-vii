import { sfx } from './sfx';
import { bus, cabinPower, el, popLabel } from './utils';
import { persist } from './persist';

/**
 * Programmatic access to controls, keyed like the persistence keys
 * ('lever:MIX', 'btn:AUTOPILOT', ...). Used by scenarios to move controls
 * as if the console itself (or a fault) did it.
 */
export const controls = new Map<string, (value: number | boolean) => void>();
/** The current value of the on/off controls (latching keys, toggles, ignition keys, screen power), same keys as `controls`. */
export const controlValues = new Map<string, () => number | boolean>();
/** Where each lever, knob and selector stands, same keys as `controls` (they keep their place in the dark). */
export const controlPositions = new Map<string, () => number>();
/** Out of fuel (campaign.ts): the four levers answer to nobody until she is in port. */
export const throttles = { dead: false };

let arcCounter = 0;
/** Build a curved SVG label that follows the top half of the button's outer circumference. */
function makeArcLabel(text: string, size: 'md' | 'lg' | 'xl'): SVGSVGElement {
  const diameter = { md: 62, lg: 78, xl: 96 }[size];
  const r = diameter / 2 + 5;
  const pad = 12;
  const w = 2 * r + pad * 2;
  const h = r + pad;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'arc-label');
  svg.setAttribute('viewBox', `${-r - pad} ${-r - pad} ${w} ${h}`);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));

  const pathId = `arc-${++arcCounter}`;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('id', pathId);
  path.setAttribute('d', `M ${-r} 0 A ${r} ${r} 0 0 1 ${r} 0`);
  path.setAttribute('fill', 'none');
  svg.appendChild(path);

  const fontSize = { md: 7, lg: 8, xl: 9 }[size];
  const letterSpacing = { md: 1.4, lg: 1.8, xl: 2.2 }[size];
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('font-size', String(fontSize));
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('letter-spacing', String(letterSpacing));
  const tp = document.createElementNS('http://www.w3.org/2000/svg', 'textPath');
  tp.setAttribute('href', `#${pathId}`);
  tp.setAttribute('startOffset', '50%');
  tp.textContent = text;
  t.appendChild(tp);
  svg.appendChild(t);
  return svg;
}

/* -------------------------------------------------------------------------- */
/*  PUSH BUTTON                                                               */
/* -------------------------------------------------------------------------- */

export interface PushButtonOpts {
  label?: string;
  sub?: string;
  color?: 'red' | 'amber' | 'green' | 'blue' | 'white';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'round' | 'square';
  latching?: boolean;   // stays pressed until pressed again
  momentary?: boolean;  // release automatically (default)
  danger?: boolean;     // shakes console + warn sound
  silent?: boolean;     // no click sounds (the caller plays its own)
  onPress?: (state: boolean) => void;
  id?: string;
}

export function pushButton(opts: PushButtonOpts): HTMLElement {
  const {
    label = '', sub = '', color = 'amber', size = 'md', shape = 'round',
    latching = false, danger = false, silent = false, onPress, id = label,
  } = opts;

  const root = el('div', {
    class: `push-btn c-${color} sz-${size} sh-${shape}${danger ? ' danger' : ''}`,
  });
  const cap = el('button', { class: 'cap', type: 'button' });
  cap.setAttribute('aria-pressed', 'false');
  if (label) cap.setAttribute('aria-label', label);
  const glow = el('span', { class: 'glow' });
  const rim = el('span', { class: 'rim' });
  const face = el('span', { class: 'face' });
  const gloss = el('span', { class: 'gloss' });
  const legend = el('span', { class: 'legend', textContent: label });
  face.append(gloss, legend);
  cap.append(rim, glow, face);
  if (label && size !== 'sm') cap.append(makeArcLabel(label, size));
  root.append(cap);
  if (sub) root.append(el('div', { class: 'sub', textContent: sub }));

  let latched = false;
  const key = latching && id ? `btn:${id}` : '';
  if (key && persist.get(key, false)) {
    latched = true;
    cap.classList.add('latched');
    cap.setAttribute('aria-pressed', 'true');
    queueMicrotask(() => onPress?.(true));
  }

  const press = () => {
    cap.classList.add('down');
    if (danger) {
      sfx.warn();
    } else if (!silent) {
      sfx.buttonDown();
    }
    if (!latching) {
      // momentary
      onPress?.(true);
      bus.emit({ type: 'button', source: id, value: true });
    }
  };
  const release = () => {
    if (!cap.classList.contains('down')) return;
    if (latching) {
      latched = !latched;
      cap.classList.toggle('latched', latched);
      cap.setAttribute('aria-pressed', String(latched));
      onPress?.(latched);
      if (key) persist.set(key, latched);
      bus.emit({ type: 'button', source: id, value: latched });
    } else {
      onPress?.(false);
      bus.emit({ type: 'button', source: id, value: false });
    }
    cap.classList.remove('down');
    if (!danger && !silent) sfx.buttonUp();
  };
  if (key) {
    controlValues.set(key, () => latched);
    controls.set(key, (v) => {
      const want = Boolean(v);
      if (want === latched) return;
      latched = want;
      cap.classList.toggle('latched', latched);
      cap.setAttribute('aria-pressed', String(latched));
      if (latched) sfx.buttonDown(); else sfx.buttonUp();
      onPress?.(latched);
      persist.set(key, latched);
      bus.emit({ type: 'button', source: id, value: latched });
    });
  }

  cap.addEventListener('pointerdown', (e) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    press();
  });
  cap.addEventListener('pointerup', release);
  cap.addEventListener('pointerleave', () => {
    if (cap.classList.contains('down') && !latched) release();
  });
  cap.addEventListener('pointercancel', release);
  cap.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!cap.classList.contains('down')) press();
    }
  });
  cap.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') release();
  });

  return root;
}

/* -------------------------------------------------------------------------- */
/*  TOGGLE SWITCH (with optional safety cover)                                */
/* -------------------------------------------------------------------------- */

export interface ToggleOpts {
  label?: string;
  onLabel?: string;
  offLabel?: string;
  covered?: boolean;
  initial?: boolean;
  onChange?: (v: boolean) => void;
  id?: string;
}

export function toggle(opts: ToggleOpts): HTMLElement {
  const { label = '', onLabel = 'ON', offLabel = 'OFF', covered = false, initial = false, onChange, id = label } = opts;
  const root = el('div', { class: `toggle ${covered ? 'has-cover' : ''}` });
  const stem = el('div', { class: 'stem' });
  const bat = el('button', { class: 'bat', type: 'button' });
  bat.setAttribute('role', 'switch');
  const dot = el('span', { class: 'dot' });
  bat.append(dot);
  stem.append(
    el('div', { class: 'ticks' }, [
      el('span', { class: 'tick-on', textContent: onLabel }),
      el('span', { class: 'tick-off', textContent: offLabel }),
    ]),
    bat,
  );
  root.append(stem);
  if (label) root.append(el('div', { class: 'toggle-label', textContent: label }));

  let cover: HTMLElement | null = null;
  let coverOpen = !covered;
  if (covered) {
    cover = el('div', { class: 'cover' });
    const flap = el('div', { class: 'cover-flap' });
    cover.append(flap);
    root.append(cover);
    cover.addEventListener('click', () => {
      coverOpen = !coverOpen;
      cover!.classList.toggle('open', coverOpen);
      sfx.latch();
    });
  }

  let on = initial;
  const set = (v: boolean, silent = false) => {
    on = v;
    bat.classList.toggle('on', on);
    bat.setAttribute('aria-checked', String(on));
    if (!silent) {
      if (on) sfx.toggleOn();
      else sfx.toggleOff();
      onChange?.(on);
      if (id) persist.set(`tog:${id}`, on);
      bus.emit({ type: 'toggle', source: id, value: on });
    }
  };
  const start = id ? persist.get(`tog:${id}`, initial) : initial;
  set(start, true);
  if (start !== initial) queueMicrotask(() => onChange?.(start));
  if (id) controls.set(`tog:${id}`, (v) => { if (Boolean(v) !== on) set(Boolean(v)); });
  if (id) controlValues.set(`tog:${id}`, () => on);

  // Clicking anywhere on the switch plate flips it, not just the small lever.
  root.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    if (t.closest('.bat') || t.closest('.cover')) return;
    bat.click();
  });

  bat.addEventListener('click', () => {
    if (covered && !coverOpen) {
      sfx.clunk();
      cover?.classList.add('shake');
      setTimeout(() => cover?.classList.remove('shake'), 300);
      return;
    }
    set(!on);
    if (covered && coverOpen) {
      coverOpen = false;
      cover?.classList.remove('open');
    }
  });

  return root;
}

/* -------------------------------------------------------------------------- */
/*  ROTARY KNOB                                                               */
/* -------------------------------------------------------------------------- */

export interface KnobOpts {
  label?: string;
  min?: number;
  max?: number;
  steps?: number;   // if provided, snaps to discrete positions
  initial?: number;
  unit?: string;
  onChange?: (v: number) => void;
  id?: string;
  detent?: number;  // a value the knob clicks into and rests on (the 0 of a centred knob)
}

export function knob(opts: KnobOpts): HTMLElement {
  const { label = '', min = 0, max = 100, steps, initial = min, unit = '', onChange, id = label, detent } = opts;
  const root = el('div', { class: 'knob' });
  const body = el('div', { class: 'knob-body' });
  const ring = el('div', { class: 'ring' });
  const dial = el('div', { class: 'dial', tabIndex: 0 });
  const indicator = el('span', { class: 'indicator' });
  const grip = el('span', { class: 'grip' });
  dial.append(grip, indicator);
  body.append(ring, dial);
  const readout = el('div', { class: 'readout' });
  root.append(body);
  if (label) root.append(el('div', { class: 'knob-label', textContent: label }));
  root.append(readout);

  // Tick marks radiate from ring center: rotate then translate outward.
  const tickCount = steps ?? 11;
  const majorEvery = steps ? 1 : Math.max(1, Math.floor((tickCount - 1) / 2));
  for (let i = 0; i < tickCount; i++) {
    const t = el('span', { class: 'ktick' });
    if (i === 0 || i === tickCount - 1 || i % majorEvery === 0) t.classList.add('major');
    const angle = -135 + (270 * i) / (tickCount - 1);
    t.style.transform = `rotate(${angle}deg) translateY(-40px)`;
    ring.append(t);
  }

  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const key = id ? `knob:${id}` : '';
  let value = key ? clamp(persist.get(key, initial)) : initial;
  if (value !== initial) queueMicrotask(() => onChange?.(value));
  const snap = (v: number) => {
    if (!steps) return v;
    const step = (max - min) / (steps - 1);
    return Math.round((v - min) / step) * step + min;
  };
  const render = () => {
    const angle = -135 + (270 * (value - min)) / (max - min);
    dial.style.transform = `rotate(${angle}deg)`;
    readout.textContent = (Number.isInteger(value) ? value : value.toFixed(1)) + unit;
  };
  const set = (v: number, silent = false) => {
    const nv = snap(clamp(v));
    if (nv === value) return;
    const prev = value;
    value = nv;
    render();
    if (!silent) {
      onChange?.(value);
      if (key) persist.set(key, value);
      bus.emit({ type: 'knob', source: id, value });
      if (steps || value === detent || Math.abs(value - prev) > (max - min) / 40) sfx.tick();
    }
  };
  render();
  if (key) controls.set(key, (v) => set(Number(v)));
  if (key) controlPositions.set(key, () => value);

  let dragging = false;
  let lastAngle = 0;
  let turned = 0;   // where the hand has turned it to, before any detent or step takes hold
  const DETENT_WIDTH = (max - min) / 20;
  const angleFromEvent = (e: PointerEvent) => {
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
  };
  dial.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastAngle = angleFromEvent(e);
    turned = value;
    dial.setPointerCapture(e.pointerId);
    dial.classList.add('active');
  });
  dial.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const a = angleFromEvent(e);
    let d = a - lastAngle;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    lastAngle = a;
    // 270° sweep covers full min→max range
    turned = clamp(turned + (d / 270) * (max - min));
    set(detent !== undefined && Math.abs(turned - detent) <= DETENT_WIDTH ? detent : turned);
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    dial.classList.remove('active');
    sfx.buttonUp();
  };
  dial.addEventListener('pointerup', stop);
  dial.addEventListener('pointercancel', stop);
  const stepSize = steps ? (max - min) / (steps - 1) : (max - min) / 40;
  /** One notch of the wheel or an arrow key. It stops on the detent rather than stepping over it. */
  const nudge = (dir: 1 | -1) => {
    const next = value + dir * stepSize;
    const lands = detent !== undefined && value !== detent
      && ((value - detent) * (next - detent) <= 0 || Math.abs(next - detent) < stepSize / 2);
    set(lands ? detent : next);
  };
  dial.addEventListener('wheel', (e) => {
    e.preventDefault();
    nudge(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  dial.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); nudge(1); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); nudge(-1); }
  });

  return root;
}

/* -------------------------------------------------------------------------- */
/*  LEVER / THROTTLE                                                          */
/* -------------------------------------------------------------------------- */

export interface LeverOpts {
  label?: string;
  min?: number;
  max?: number;
  initial?: number;
  color?: 'red' | 'amber' | 'green' | 'blue';
  onChange?: (v: number) => void;
  id?: string;
}

export function lever(opts: LeverOpts): HTMLElement {
  const { label = '', min = 0, max = 100, initial = 0, color = 'amber', onChange, id = label } = opts;
  const root = el('div', { class: `lever c-${color}` });
  const track = el('div', { class: 'track' });
  const scale = el('div', { class: 'scale' });
  for (let i = 0; i <= 10; i++) {
    scale.append(el('span', { class: 'lscale-tick', textContent: i % 5 === 0 ? String(Math.round(min + ((max - min) * i) / 10)) : '' }));
  }
  const grip = el('div', { class: 'grip', tabIndex: 0 });
  grip.append(el('span', { class: 'grip-cap l' }), el('span', { class: 'grip-band' }), el('span', { class: 'grip-cap r' }));
  track.append(scale, grip);
  // Small digital screen above the track showing the current setting.
  const screen = el('div', { class: 'lever-screen' });
  const screenBack = el('span', { class: 'lever-screen-back', textContent: '888' });
  const screenText = el('span', { class: 'lever-screen-text' });
  screen.append(screenBack, screenText);
  root.append(screen, track);
  if (label) root.append(el('div', { class: 'lever-label', textContent: label }));

  const bar = el('div', { class: 'lever-fill' });
  track.prepend(bar);

  const key = id ? `lever:${id}` : '';
  let value = key ? Math.max(min, Math.min(max, persist.get(key, initial))) : initial;
  if (value !== initial) queueMicrotask(() => onChange?.(value));
  const render = () => {
    const p = (value - min) / (max - min);
    // Grip travels inside the track: its centre spans the full range.
    grip.style.bottom = `calc(${p} * (100% - var(--grip-h)))`;
    bar.style.height = `${p * 100}%`;
    screenText.textContent = String(Math.round(p * 100));
    screen.classList.toggle('hot', p >= 0.85);
  };
  const set = (v: number, silent = false) => {
    const nv = Math.max(min, Math.min(max, v));
    if (Math.abs(nv - value) < 0.001) return;
    const prev = value;
    value = nv;
    render();
    if (!silent) {
      onChange?.(value);
      if (key) persist.set(key, value);
      bus.emit({ type: 'lever', source: id, value });
      if (Math.abs(value - prev) > (max - min) / 30) sfx.tick();
    }
  };
  render();

  if (key) {
    controlPositions.set(key, () => value);
    let autoTimer: number | undefined;
    controls.set(key, (v) => {
      if (throttles.dead) return;
      // Let the grip visibly slide to its new position.
      root.classList.add('auto-move');
      window.clearTimeout(autoTimer);
      autoTimer = window.setTimeout(() => root.classList.remove('auto-move'), 650);
      set(Number(v));
      sfx.clunk();
    });
  }

  let dragging = false;
  let originY = 0;
  let originVal = 0;
  grip.addEventListener('pointerdown', (e) => {
    if (throttles.dead) { popLabel(grip, 'NO FUEL'); return; }
    dragging = true;
    originY = e.clientY;
    originVal = value;
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('active');
    sfx.buttonDown();
  });
  grip.addEventListener('pointermove', (e) => {
    if (!dragging || throttles.dead) return;
    const trackH = track.getBoundingClientRect().height - grip.getBoundingClientRect().height; // both on-screen sizes (tiles can be scaled)
    const dy = originY - e.clientY;
    set(originVal + (dy / trackH) * (max - min));
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    grip.classList.remove('active');
    sfx.clunk();
  };
  grip.addEventListener('pointerup', stop);
  grip.addEventListener('pointercancel', stop);
  grip.addEventListener('keydown', (e) => {
    if (throttles.dead) return;
    const stepSize = (max - min) / 20;
    if (e.key === 'ArrowUp') { e.preventDefault(); set(value + stepSize); }
    if (e.key === 'ArrowDown') { e.preventDefault(); set(value - stepSize); }
  });

  return root;
}

/* -------------------------------------------------------------------------- */
/*  RADIO GROUP                                                               */
/* -------------------------------------------------------------------------- */

export interface RadioGroupOpts {
  label?: string;
  options: string[];
  notes?: string[];     // small print under each option
  icons?: string[];     // SVG markup drawn in each option's lamp
  initial?: number;
  onChange?: (v: string, i: number) => void;
  id?: string;
}

export function radioGroup(opts: RadioGroupOpts): HTMLElement {
  const { label = '', options, notes, icons, initial = 0, onChange, id = label } = opts;
  const root = el('div', { class: 'radio-group' });
  if (label) root.append(el('div', { class: 'rg-label', textContent: label }));
  const list = el('div', { class: 'rg-list' });
  root.append(list);
  const items: HTMLElement[] = [];
  const key = id ? `radio:${id}` : '';
  const saved = key ? persist.get(key, initial) : initial;
  let selected = saved >= 0 && saved < options.length ? saved : initial;
  if (selected !== initial) queueMicrotask(() => onChange?.(options[selected], selected));
  options.forEach((opt, i) => {
    const row = el('button', { class: 'rg-item', type: 'button' });
    const led = el('span', { class: 'rg-led' });
    if (icons?.[i]) led.innerHTML = icons[i];
    const txt = el('span', { class: 'rg-txt', textContent: opt });
    row.append(led, txt);
    if (notes?.[i]) row.append(el('span', { class: 'rg-note', textContent: notes[i] }));
    row.addEventListener('click', () => {
      if (i === selected) return;
      selected = i;
      items.forEach((it, j) => it.classList.toggle('selected', j === i));
      sfx.radio();
      onChange?.(opt, i);
      if (key) persist.set(key, i);
      bus.emit({ type: 'radio', source: id, value: opt });
    });
    list.append(row);
    items.push(row);
  });
  items[selected]?.classList.add('selected');
  if (key) {
    controlPositions.set(key, () => selected);
    controls.set(key, (v) => {
      const i = Number(v);
      if (i === selected || i < 0 || i >= options.length) return;
      selected = i;
      items.forEach((it, j) => it.classList.toggle('selected', j === i));
      sfx.radio();
      onChange?.(options[i], i);
      persist.set(key, i);
      bus.emit({ type: 'radio', source: id, value: options[i] });
    });
  }
  return root;
}

/* -------------------------------------------------------------------------- */
/*  ANALOG GAUGE                                                              */
/* -------------------------------------------------------------------------- */

export interface GaugeOpts {
  label?: string;
  min?: number;
  max?: number;
  redline?: number;
  unit?: string;
  driver?: () => number; // called each frame to get current value
  warnBelow?: boolean;    // red zone is under the redline (e.g. fuel)
  always?: boolean;      // keeps reading while the cabin is dark
}

export function gauge(opts: GaugeOpts): HTMLElement {
  const { label = '', min = 0, max = 100, redline = 80, unit = '', driver, warnBelow = false, always = false } = opts;
  const root = el('div', { class: `gauge${always ? ' always' : ''}` });
  const live = () => always || cabinPower.on;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 200 130');
  svg.setAttribute('class', 'gauge-svg');
  svg.innerHTML = `
    <defs>
      <radialGradient id="gbg" cx="50%" cy="90%" r="90%">
        <stop offset="0%" stop-color="#1a1d22" />
        <stop offset="100%" stop-color="#0a0c0e" />
      </radialGradient>
    </defs>
    <path d="M 20 110 A 80 80 0 0 1 180 110" stroke="#232a30" stroke-width="14" fill="none" stroke-linecap="round"/>
    <path d="M 20 110 A 80 80 0 0 1 180 110" fill="url(#gbg)"/>
  `;
  // ticks
  const tickG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  for (let i = 0; i <= 20; i++) {
    const a = -Math.PI + (Math.PI * i) / 20;
    const x1 = 100 + Math.cos(a) * 70;
    const y1 = 110 + Math.sin(a) * 70;
    const x2 = 100 + Math.cos(a) * (i % 5 === 0 ? 58 : 63);
    const y2 = 110 + Math.sin(a) * (i % 5 === 0 ? 58 : 63);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    const t = min + ((max - min) * i) / 20;
    line.setAttribute('stroke', (warnBelow ? t <= redline : t >= redline) ? '#ff4a4a' : '#7a8790');
    line.setAttribute('stroke-width', i % 5 === 0 ? '2.5' : '1.2');
    tickG.appendChild(line);
  }
  svg.appendChild(tickG);
  // The needle (and hub) live in a separate overlay SVG that is turned with a
  // CSS transform: the compositor moves it, so the dial is never repainted.
  const needleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  needleSvg.setAttribute('viewBox', '0 0 200 130');
  needleSvg.setAttribute('class', 'gauge-svg gauge-needle-layer');
  needleSvg.setAttribute('aria-hidden', 'true');
  const needleG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  needleG.setAttribute('class', 'gauge-needle');
  const needle = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  needle.setAttribute('points', '100,52 102,108 98,108');
  needle.setAttribute('fill', '#ff8c1a');
  const tail = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  tail.setAttribute('points', '96,111 104,111 100,120');
  tail.setAttribute('fill', '#ff8c1a');
  needleG.append(needle, tail);
  needleSvg.appendChild(needleG);
  const hub = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  hub.setAttribute('cx', '100'); hub.setAttribute('cy', '110'); hub.setAttribute('r', '4');
  hub.setAttribute('fill', '#111'); hub.setAttribute('stroke', '#333'); hub.setAttribute('stroke-width', '1');
  needleSvg.appendChild(hub); // centred on the pivot, so turning it changes nothing

  root.append(el('div', { class: 'gauge-dial' }, [svg, needleSvg]));
  const readout = el('div', { class: 'gauge-readout', textContent: '--' + unit });
  root.append(readout);
  if (label) root.append(el('div', { class: 'gauge-label', textContent: label }));

  let current = min;
  let target = min;
  const setTarget = (v: number) => { target = Math.max(min, Math.min(max, v)); };
  (root as any).setValue = setTarget;

  // Only write to the DOM when the needle or text visibly changes: text writes
  // force a layout, attribute writes a repaint.
  let shownAngle = NaN;
  let shownText = '';
  let shownWarn = false;
  const loop = () => {
    if (driver) setTarget(driver());
    // unpowered: the needle falls back to its stop
    current += ((live() ? target : min) - current) * 0.08;
    const p = (current - min) / (max - min);
    const angle = Math.round((-90 + p * 180) * 10) / 10;
    if (angle !== shownAngle) {
      shownAngle = angle;
      needleSvg.style.transform = `rotate(${angle}deg)`;
    }
    const text = live() ? current.toFixed(0) + unit : '--' + unit;
    if (text !== shownText) {
      shownText = text;
      readout.textContent = text;
    }
    const warn = warnBelow ? current <= redline : current >= redline;
    if (warn !== shownWarn) {
      shownWarn = warn;
      readout.classList.toggle('warn', warn);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  return root;
}

/* -------------------------------------------------------------------------- */
/*  LED INDICATOR                                                             */
/* -------------------------------------------------------------------------- */

export interface LEDOpts {
  label?: string;
  color?: 'red' | 'amber' | 'green' | 'blue' | 'white';
  blink?: 'off' | 'slow' | 'fast' | 'pulse';
  on?: boolean;
}

export function led(opts: LEDOpts): HTMLElement {
  const { label = '', color = 'green', blink = 'off', on = true } = opts;
  const root = el('div', { class: `led-cell c-${color}` });
  const dot = el('span', { class: `led ${on ? 'on' : ''} b-${blink}` });
  root.append(dot);
  if (label) root.append(el('span', { class: 'led-label', textContent: label }));
  return root;
}

/* -------------------------------------------------------------------------- */
/*  SEGMENTED DISPLAY                                                         */
/* -------------------------------------------------------------------------- */

export function segmentDisplay(initial = '0000', label = ''): HTMLElement {
  const root = el('div', { class: 'seg-display' });
  if (label) root.append(el('div', { class: 'seg-label', textContent: label }));
  const screen = el('div', { class: 'seg-screen' });
  const back = el('div', { class: 'seg-back', textContent: '8'.repeat(initial.length) });
  const text = el('div', { class: 'seg-text', textContent: initial });
  screen.append(back, text);
  root.append(screen);
  (root as any).setText = (s: string) => { if (text.textContent !== s) text.textContent = s; };
  return root;
}

/* -------------------------------------------------------------------------- */
/*  KEY / IGNITION                                                            */
/* -------------------------------------------------------------------------- */

export function ignitionKey(onStart: () => void, label = 'IGNITION'): HTMLElement {
  const positions = ['OFF', 'ACC', 'ON', 'START'] as const;
  const angleOf = (i: number) => i * 40 - 60; // OFF −60°, ACC −20°, ON +20°, START +60°
  const store = `ign:${label}`;

  const root = el('div', { class: 'ignition' });
  const plate = el('div', { class: 'ig-plate' });
  const ring = el('div', { class: 'ig-ring' });
  const face = el('div', { class: 'ig-face' });
  const key = el('button', { class: 'ig-key', type: 'button', title: 'Click: turn clockwise · Right-click: turn back' });
  key.append(el('span', { class: 'ig-collar' }), el('span', { class: 'ig-bow' }));
  face.append(el('span', { class: 'ig-slot' }));
  ring.append(face, key);
  const marks = positions.map((p, i) => {
    const m = el('button', { class: `ig-pos${p === 'START' ? ' start' : ''}`, type: 'button', textContent: p, title: `Turn to ${p}` });
    m.dataset.label = p;
    m.style.setProperty('--a', `${angleOf(i)}deg`);
    m.addEventListener('click', () => turnTowards(i));
    return m;
  });
  plate.append(...marks, ring);
  const lamp = el('span', { class: 'ig-lamp' });
  root.append(plate, el('div', { class: 'ig-label' }, [lamp, el('span', { textContent: label })]));

  let idx = Math.min(2, persist.get(store, 0));
  let springTimer: number | undefined;
  let stepTimer: number | undefined;

  const render = () => {
    key.style.transform = `rotate(${angleOf(idx)}deg)`;
    root.dataset.pos = positions[idx];
    marks.forEach((m, i) => m.classList.toggle('active', i === idx));
  };

  /** Move one detent. `emit` = a real (user) turn that the console hears. */
  const step = (to: number, emit = true) => {
    to = Math.max(0, Math.min(3, to));
    if (to === idx) return;
    idx = to;
    render();
    if (positions[idx] === 'START') {
      sfx.clunk();
      root.classList.add('cranking');
      if (emit) onStart();
      window.clearTimeout(springTimer);
      springTimer = window.setTimeout(() => {
        root.classList.remove('cranking');
        idx = 2; // spring back to ON
        render();
        persist.set(store, idx);
        bus.emit({ type: 'ignition', source: label, value: 'ON' });
      }, 550);
    } else {
      sfx.latch();
      persist.set(store, idx);
    }
    if (emit) bus.emit({ type: 'ignition', source: label, value: positions[idx] });
  };

  /** Turn detent by detent towards a position (clicking a mark). */
  const turnTowards = (target: number) => {
    window.clearTimeout(stepTimer);
    if (root.classList.contains('cranking')) return;
    const go = () => {
      if (idx === target) return;
      step(idx + Math.sign(target - idx));
      if (idx !== target && positions[idx] !== 'START') stepTimer = window.setTimeout(go, 140);
    };
    go();
  };

  key.addEventListener('click', () => {
    if (root.classList.contains('cranking')) return;
    window.clearTimeout(stepTimer);
    step(idx + 1);
  });
  key.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    if (root.classList.contains('cranking')) return;
    window.clearTimeout(stepTimer);
    step(idx - 1);
  });

  render();
  controls.set(store, (v) => step(Math.min(2, Number(v)), true));
  controlValues.set(store, () => (idx === 3 ? 2 : idx)); // START springs back to ON
  return root;
}
